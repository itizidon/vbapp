/** Explicit, local-only sample feedback. Never part of the catalog/deployment seed. */
import { PrismaClient, FeedbackStatus } from "@prisma/client";
import { createHash } from "node:crypto";
import { parseArgs } from "node:util";
import { ClerkUserService } from "../src/auth/clerk/users";
import { SelfAssessmentsService } from "../src/self-assessments/self-assessments.service";
import { InternalRatingsService } from "../src/internal-ratings/internal-ratings.service";
import { ratingTransaction } from "../src/internal-ratings/transaction";
import type { PrismaService } from "../src/prisma/prisma.service";

class DemoSeedError extends Error {}

const VERSION = "bvbtips-feedback-demo-v1";
const MARKER = "[Sample feedback]";
export const SKILLS = ["attack", "defense", "passing", "setting", "serving"];
const observations: Record<string, string[]> = {
  attack: [
    "Good approach timing and contact height.",
    "Try varying your shots instead of always swinging hard.",
    "Keep the ball in front of your hitting shoulder.",
  ],
  defense: [
    "You read the hitter well and stayed balanced.",
    "Start lower and take a small split step before contact.",
    "Communicate line and angle responsibilities earlier.",
  ],
  passing: [
    "Your platform stayed stable on routine serves.",
    "Move your feet before reaching for the ball.",
    "Aim the pass high enough to give your partner time.",
  ],
  setting: [
    "Your sets gave your partner a comfortable approach.",
    "Square your shoulders toward the target earlier.",
    "Use your legs to control longer sets.",
  ],
  serving: [
    "Your deep serves created pressure.",
    "Keep the toss consistent when targeting the sidelines.",
    "Mix short and deep serves to move the receiver.",
  ],
};
export function fixtureId(playerId: string, key: string) {
  const bytes = createHash("sha256")
    .update(`${VERSION}:${playerId}:${key}`)
    .digest()
    .subarray(0, 16);
  bytes[6] = (bytes[6] & 15) | 80;
  bytes[8] = (bytes[8] & 63) | 128;
  const h = bytes.toString("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}
export function scenario(index: number) {
  const kind = index % 8;
  return {
    guest: kind === 0,
    inbox: kind >= 5,
    assigned: kind >= 2,
    combined: kind === 2 || kind === 5,
    status: (
      [
        "PUBLISHED",
        "PUBLISHED",
        "PUBLISHED",
        "PENDING",
        "REJECTED",
        "PENDING",
        "PUBLISHED",
        "REJECTED",
      ] as FeedbackStatus[]
    )[kind],
  };
}
export function localSeedOptions(args: string[], env = process.env) {
  const { values } = parseArgs({
    args,
    options: {
      email: { type: "string" },
      "player-id": { type: "string" },
      count: { type: "string", default: "80" },
      execute: { type: "boolean", default: false },
      "dry-run": { type: "boolean", default: false },
      "create-demo-reviewers": { type: "boolean", default: false },
      "reviewer-id": { type: "string", multiple: true },
    },
  });
  const count = Number(values.count);
  if (!Number.isSafeInteger(count) || count < 1 || count > 100)
    throw new DemoSeedError("Choose --count between 1 and 100 (default 80).");
  if (!!values.email === !!values["player-id"])
    throw new DemoSeedError("Choose exactly one --email or --player-id.");
  const url = new URL(env.DATABASE_URL ?? "");
  if (
    !["postgres:", "postgresql:"].includes(url.protocol) ||
    !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) ||
    env.NODE_ENV === "production" ||
    ![undefined, "local", "development", "test"].includes(env.APP_ENV)
  )
    throw new DemoSeedError(
      "Sample feedback is restricted to a local development database.",
    );
  if (!env.CLERK_SECRET_KEY?.startsWith("sk_test_"))
    throw new DemoSeedError(
      "A development Clerk instance (sk_test_) is required.",
    );
  return {
    email: values.email,
    playerId: values["player-id"],
    count,
    execute: !!values.execute && !values["dry-run"],
    createDemoReviewers: !!values["create-demo-reviewers"],
    reviewerIds: [...new Set(values["reviewer-id"] ?? [])],
    target: {
      host: url.hostname,
      port: url.port || "5432",
      database: decodeURIComponent(url.pathname.slice(1)),
    },
  };
}

export async function seedFeedbackDemo(
  db: PrismaService,
  users: ClerkUserService,
  playerId: string,
  reviewerIds: string[],
  count = 80,
  now = new Date(),
) {
  if (!reviewerIds.length || reviewerIds.includes(playerId))
    throw new DemoSeedError(
      "Choose at least one distinct registered test reviewer.",
    );
  const sport = await db.sport.findUnique({
    where: { slug: "beach-volleyball" },
    include: { skills: { where: { active: true } } },
  });
  if (!sport)
    throw new DemoSeedError("Run the catalog seed first: pnpm prisma:seed.");
  const skills = SKILLS.map((slug) =>
    sport.skills.find((skill) => skill.slug === slug),
  );
  if (skills.some((skill) => !skill))
    throw new DemoSeedError(
      "The Beach Volleyball catalog must contain all five skills.",
    );
  const selected = skills.map((skill) => skill!);
  const assessments = new SelfAssessmentsService(db, users);
  for (const id of [playerId, ...reviewerIds]) {
    const [assessment] = await assessments.list(id);
    const initialized = await db.playerInternalRating.count({
      where: { userId: id, skillId: { in: selected.map((s) => s.id) } },
    });
    if (!assessment || assessment.sportId !== sport.id || initialized !== 5)
      throw new DemoSeedError(
        "Finish Beach Volleyball onboarding for the target and registered test reviewers before seeding.",
      );
  }
  const internal = new InternalRatingsService(db);
  let created = 0,
    skipped = 0;
  for (let i = 0; i < count; i++) {
    const state = scenario(i),
      reviewer = reviewerIds[Math.floor(i / 8) % reviewerIds.length];
    const recipientId = state.inbox ? reviewer : playerId;
    const reviewerId = state.guest ? null : state.inbox ? playerId : reviewer;
    const id = fixtureId(playerId, `feedback:${i}`);
    const stamp = new Date(now.getTime() - (count - 1 - i) * 12 * 3600000);
    const result = await ratingTransaction(db, async (tx) => {
      const previous = await tx.feedback.findUnique({ where: { id } });
      if (previous) {
        if (
          previous.recipientId !== recipientId ||
          previous.reviewerId !== reviewerId ||
          !previous.overallComment?.startsWith(MARKER)
        )
          throw new DemoSeedError(
            "Seed identity conflicts with existing data; keep the original reviewer selection when resuming.",
          );
        return false;
      }
      const matchIds = [
        fixtureId(playerId, `match:${i}:0`),
        ...(state.combined ? [fixtureId(playerId, `match:${i}:1`)] : []),
      ];
      for (const [j, matchId] of matchIds.entries()) {
        await tx.match.create({
          data: {
            id: matchId,
            createdById: playerId,
            sportId: sport.id,
            status: "COMPLETED",
            playedAt: new Date(stamp.getTime() - (j + 1) * 3600000),
            description: `${MARKER} practice ${i + 1}${state.combined ? `, game ${j + 1}` : ""}`,
            teams: {
              create: [
                {
                  teamNumber: 1,
                  score: i % 2 ? 21 : 17,
                  participants: { create: [{ userId: playerId }] },
                },
                {
                  teamNumber: 2,
                  score: i % 2 ? 18 : 21,
                  participants: {
                    create: [
                      { userId: reviewer },
                      { guestName: "Demo practice partner" },
                    ],
                  },
                },
              ],
            },
          },
        });
      }
      const linkId = fixtureId(playerId, `link:${i}`);
      await tx.feedbackLink.create({
        data: {
          id: linkId,
          recipientId,
          assignedReviewerId: state.assigned ? reviewerId : null,
          sportId: sport.id,
          matchId: state.combined ? null : matchIds[0],
          mode: state.combined ? "COMBINED_MATCHES" : "INDIVIDUAL_MATCHES",
          tokenHash: createHash("sha256")
            .update(`${VERSION}:${id}:nonshareable-demo-link`)
            .digest("hex"),
          createdAt: stamp,
          expiresAt: new Date(stamp.getTime() + 86400000),
          requestMatches: {
            create: matchIds.map((matchId, displayOrder) => ({
              matchId,
              displayOrder,
            })),
          },
        },
      });
      const submissionId = fixtureId(playerId, `submission:${i}`);
      await tx.feedbackSubmission.create({
        data: {
          id: submissionId,
          feedbackLinkId: linkId,
          clientSubmissionId: fixtureId(playerId, `client:${i}`),
          payloadHash: createHash("sha256")
            .update(`${VERSION}:${id}`)
            .digest("hex"),
          createdAt: stamp,
        },
      });
      const approved = !state.guest && state.status === "PUBLISHED";
      await tx.feedback.create({
        data: {
          id,
          recipientId,
          reviewerId,
          sportId: sport.id,
          feedbackLinkId: linkId,
          submissionId,
          matchId: state.combined ? null : matchIds[0],
          ...(state.combined
            ? {
                associatedMatches: {
                  create: matchIds.map((matchId) => ({ matchId })),
                },
              }
            : {}),
          submittedAt: stamp,
          createdAt: stamp,
          updatedAt: stamp,
          submittedById: state.assigned ? recipientId : reviewerId,
          guestName: state.guest ? `Demo guest ${Math.floor(i / 8) + 1}` : null,
          guestInviteNonce: state.guest
            ? fixtureId(playerId, `nonce:${i}`)
            : null,
          approvalRequired: state.assigned,
          status: state.status,
          approvedById: approved ? reviewerId : null,
          approvedAt: approved ? stamp : null,
          rejectedById: state.status === "REJECTED" ? reviewerId : null,
          rejectedAt: state.status === "REJECTED" ? stamp : null,
          rejectionReason:
            state.status === "REJECTED"
              ? "Sample review: not an accurate description of my feedback."
              : null,
          overallComment: `${MARKER} ${state.guest ? "Guest" : "Registered player"} review ${i + 1}. ${state.combined ? "Feedback covers both practice games." : "Good practice session with clear areas to improve."}`,
          // Synthetic data never grants privacy consent or triggers paid AI work.
          privateAnalyticsAllowed: false,
          privateCoachingAllowed: false,
          publicAnalyticsAllowed: false,
          pendingAiAllowed: false,
          analyticsAllowed: false,
          evidenceAllowed: false,
        },
      });
      for (const [j, skill] of selected.entries()) {
        await tx.feedbackRating.create({
          data: {
            feedbackId: id,
            skillId: skill.id,
            rating: Number((2 + ((i * 7 + j * 3) % 31) / 10).toFixed(1)),
            comment: `${MARKER} ${observations[skill.slug][(i + j) % 3]}`,
            createdAt: stamp,
            updatedAt: stamp,
            ...(await internal.snapshotReviewerInfluence(
              tx,
              reviewerId,
              skill.id,
            )),
          },
        });
      }
      if (approved) await internal.syncFeedback(tx, id);
      return true;
    });
    if (result) created++;
    else skipped++;
  }
  return { created, skipped, totalRequested: count };
}

export async function main(args = process.argv.slice(2)) {
  const options = localSeedOptions(args);
  const db = new PrismaClient() as PrismaService;
  const users = new ClerkUserService(db);
  try {
    const api = users.client();
    const target = options.playerId
      ? await users.getUserById(options.playerId, true)
      : (
          await api.users.getUserList({
            emailAddress: [options.email!],
            limit: 2,
          })
        ).data[0];
    if (!target || target.banned || target.locked)
      throw new DemoSeedError(
        "The requested development Clerk account was not found.",
      );
    const names = [1, 2].map(
      (i) =>
        `bvb_demo_${createHash("sha256").update(target.id).digest("hex").slice(0, 8)}_${i}`,
    );
    const reviewers = [...options.reviewerIds];
    const existingDemos = options.createDemoReviewers
      ? (await api.users.getUserList({ username: names, limit: 10 })).data
      : [];
    for (const user of existingDemos) {
      if (
        (
          user.privateMetadata.feedbackDemoSeed as
            { playerId?: string } | undefined
        )?.playerId !== target.id
      )
        throw new DemoSeedError(
          "A demo username is already owned by another account.",
        );
    }
    if (!options.createDemoReviewers && !reviewers.length)
      throw new DemoSeedError(
        "Supply --reviewer-id user_... or explicitly use --create-demo-reviewers.",
      );
    if (reviewers.includes(target.id))
      throw new DemoSeedError(
        "The recipient cannot review their own feedback.",
      );
    for (const reviewer of reviewers) await users.getUserById(reviewer, true);
    const ids = Array.from({ length: options.count }, (_, i) =>
      fixtureId(target.id, `feedback:${i}`),
    );
    const existing = await db.feedback.count({ where: { id: { in: ids } } });
    const mix = Array.from({ length: options.count }, (_, i) =>
      scenario(i),
    ).reduce(
      (a, s) => {
        const key = `${s.inbox ? "approvalInbox" : "received"}:${s.guest ? "guest" : "registered"}:${s.status}`;
        a[key] = (a[key] ?? 0) + 1;
        return a;
      },
      {} as Record<string, number>,
    );
    console.log(
      JSON.stringify(
        {
          target: options.target,
          account: { id: target.id, username: target.username },
          execute: options.execute,
          count: options.count,
          existing,
          remaining: options.count - existing,
          mix,
          demoAccountsToCreate: options.createDemoReviewers
            ? names.filter(
                (name) => !existingDemos.some((u) => u.username === name),
              )
            : [],
          aiOperations: 0,
          note: "Sample data affects local rating calculations. Privacy permissions stay off. Existing seed rows are preserved on reruns.",
        },
        null,
        2,
      ),
    );
    if (!options.execute) return;
    const sport = await db.sport.findUnique({
      where: { slug: "beach-volleyball" },
      include: { skills: { where: { active: true } } },
    });
    if (
      !sport ||
      !SKILLS.every((slug) => sport.skills.some((s) => s.slug === slug))
    )
      throw new DemoSeedError("Seed all five Beach Volleyball skills first.");
    const assessments = new SelfAssessmentsService(db, users);
    const [current] = await assessments.list(target.id);
    if (!current || current.sportId !== sport.id)
      throw new DemoSeedError(
        "Complete your current Beach Volleyball onboarding before seeding.",
      );
    if (options.createDemoReviewers) {
      for (const [index, username] of names.entries()) {
        const user =
          existingDemos.find((u) => u.username === username) ??
          (await api.users.createUser({
            username,
            emailAddress: [`${username}+clerk_test@example.com`],
            firstName: "Demo",
            lastName: `Reviewer ${index + 1}`,
            skipPasswordRequirement: true,
            privateMetadata: {
              feedbackDemoSeed: { version: VERSION, playerId: target.id },
            },
          }));
        if (!reviewers.includes(user.id)) reviewers.push(user.id);
        // Only accounts owned by this fixture receive fabricated profile data.
        if (!(await assessments.list(user.id)).length)
          await assessments.onboard(user.id, {
            birthDate: "1998-06-15",
      heightInches: 71,
            sportId: sport.id,
            overallLevel: "BB",
            ratings: sport.skills
              .filter((s) => SKILLS.includes(s.slug))
              .map((s) => ({ skillId: s.id, rating: 3 + index })),
          });
      }
    }
    console.log(
      JSON.stringify(
        await seedFeedbackDemo(
          db,
          users,
          target.id,
          [...new Set(reviewers)],
          options.count,
        ),
      ),
    );
  } finally {
    await db.$disconnect();
  }
}
if (require.main === module)
  main().catch((error) => {
    console.error(
      error instanceof DemoSeedError
        ? error.message
        : "Sample feedback seed failed. Check local configuration and migrations; rerunning resumes completed rows.",
    );
    process.exitCode = 1;
  });
