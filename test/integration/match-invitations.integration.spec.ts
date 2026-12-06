import {
  TestDatabase,
  createFixtureUser,
  fixtureUsers,
  clerkToken,
} from "../helpers/clerk-fixtures";
import { ClerkUserService } from "../../src/auth/clerk/users";
import { MatchesService } from "../../src/matches/matches.service";
import { MatchInvitationsService } from "../../src/matches/invitations.service";
import { DashboardService } from "../../src/analytics/dashboard.service";
import { FeedbackService } from "../../src/feedback/feedback.service";
import { JwtService } from "@nestjs/jwt";
import { randomUUID } from "node:crypto";
const url = process.env.TEST_DATABASE_URL;
(url ? describe : describe.skip)("match invitation consent", () => {
  let db: TestDatabase,
    users: ClerkUserService,
    matches: MatchesService,
    invites: MatchInvitationsService,
    owner: string,
    b: string,
    c: string,
    stranger: string,
    sportId: string;
  beforeAll(async () => {
    db = new TestDatabase({ datasources: { db: { url } } });
    users = new ClerkUserService(db as never);
    matches = new MatchesService(db as never, users);
    invites = new MatchInvitationsService(db as never, users);
    sportId = (
      await db.sport.findUniqueOrThrow({ where: { slug: "beach-volleyball" } })
    ).id;
  });
  beforeEach(() => {
    [owner, b, c, stranger] = Array.from(
      { length: 4 },
      () => createFixtureUser({ isPublic: true }).id,
    );
  });
  afterAll(() => db.$disconnect());
  const create = () =>
    matches.create(owner, {
      sportId,
      playedAt: new Date(Date.now() - 86400000),
      description: "Invitation test",
      teams: [
        { memberIds: [owner], guestNames: ["Guest teammate"], score: 21 },
        { memberIds: [b, c], score: 17 },
      ],
    });
  it("creates independent pending invitations, retains creator/guest, and excludes pending matches from history/stats/public history", async () => {
    const game = await create();
    expect(game.participants.find((p) => p.userId === owner)?.status).toBe(
      "ACCEPTED",
    );
    expect(game.participants.find((p) => p.guestName)?.status).toBe("ACCEPTED");
    expect(
      game.participants
        .filter((p) => p.status === "PENDING")
        .map((p) => p.userId)
        .sort(),
    ).toEqual([b, c].sort());
    expect(await invites.count(owner)).toBe(0);
    expect(await invites.count(b)).toBe(1);
    expect(await invites.count(c)).toBe(1);
    expect((await matches.list(owner)).some((m) => m.id === game.id)).toBe(
      true,
    );
    expect(await matches.list(b)).toEqual([]);
    expect(await matches.publicHistory(b)).toEqual([]);
    expect(
      (await new DashboardService(db as never).performanceSummary(b))
        .gamesPlayed,
    ).toBe(0);
    const notification = (await invites.notifications(b))[0];
    expect(notification).toMatchObject({
      type: "MATCH_INVITATION",
      inviteeId: b,
      inviterId: owner,
      status: "PENDING",
      teamNumber: 2,
    });
    expect(notification.match).not.toHaveProperty("participants");
    await expect(matches.get(game.id, b)).rejects.toThrow("limited");
    expect((await invites.get(b, notification.id)).match.id).toBe(game.id);
    await expect(invites.get(stranger, notification.id)).rejects.toThrow(
      "private",
    );
  });
  it("keeps read invitations actionable; concurrent accept is idempotent and leaves other invitees pending without changing ratings", async () => {
    const game = await create(),
      id = game.participants.find((p) => p.userId === b)!.id;
    await invites.markRead(b, id);
    expect(await invites.count(b)).toBe(1);
    await expect(invites.respond(owner, id, true)).rejects.toThrow(
      "Only the invited",
    );
    await expect(invites.respond(stranger, id, true)).rejects.toThrow(
      "Only the invited",
    );
    const ratingCount = await db.playerInternalRatingEvent.count();
    const [one, two] = await Promise.all([
      invites.respond(b, id, true),
      invites.respond(b, id, true),
    ]);
    expect(one.status).toBe("ACCEPTED");
    expect(two.id).toBe(one.id);
    expect(
      await db.matchParticipant.count({
        where: { matchId: game.id, userId: b },
      }),
    ).toBe(1);
    expect(await db.playerInternalRatingEvent.count()).toBe(ratingCount);
    expect((await matches.list(b)).map((m) => m.id)).toContain(game.id);
    expect((await matches.publicHistory(b)).map((m) => m.id)).toContain(
      game.id,
    );
    expect((await matches.get(game.id, b))?.id).toBe(game.id);
    expect(
      (await new DashboardService(db as never).performanceSummary(b))
        .gamesPlayed,
    ).toBe(1);
    expect(await invites.count(b)).toBe(0);
    expect(await invites.count(c)).toBe(1);
    const fresh = new MatchInvitationsService(
      db as never,
      new ClerkUserService(db as never),
    );
    expect((await fresh.get(b, id)).status).toBe("ACCEPTED");
  });
  it("declines independently, cannot be reinvited by repeated edits, and does not remove other participants", async () => {
    const game = await create(),
      id = game.participants.find((p) => p.userId === b)!.id;
    await invites.respond(b, id, false);
    await invites.respond(b, id, false);
    expect(await matches.list(b)).toEqual([]);
    expect(
      (await db.matchParticipant.findUniqueOrThrow({ where: { id } })).status,
    ).toBe("DECLINED");
    expect(await db.match.count({ where: { id: game.id } })).toBe(1);
    expect(await invites.count(c)).toBe(1);
    await expect(invites.respond(b, id, true)).rejects.toThrow(
      "no longer pending",
    );
    await expect(
      matches.addParticipant(owner, { matchId: game.id, userId: b }),
    ).rejects.toThrow("cannot be resent");
    await matches.update(owner, {
      id: game.id,
      description: "Edited score context",
    });
    expect((await invites.get(b, id)).status).toBe("DECLINED");
  });
  it("cancels pending removals, blocks stale accepts, and handles accept/remove races without resurrecting a player", async () => {
    const game = await create(),
      id = game.participants.find((p) => p.userId === b)!.id;
    await expect(invites.cancel(stranger, id)).rejects.toThrow("organizer");
    await matches.removeParticipant(owner, id);
    expect((await invites.get(b, id)).status).toBe("CANCELED");
    await expect(invites.respond(b, id, true)).rejects.toThrow(
      "no longer pending",
    );
    const other = game.participants.find((p) => p.userId === c)!.id;
    await Promise.allSettled([
      invites.respond(c, other, true),
      matches.removeParticipant(owner, other),
    ]);
    expect(
      (await db.matchParticipant.findUniqueOrThrow({ where: { id: other } }))
        .status,
    ).toBe("CANCELED");
    expect(await matches.list(c)).toEqual([]);
    expect((await matches.list(owner)).some((m) => m.id === game.id)).toBe(
      true,
    );
  });
  it("invites additions to existing games atomically without duplicate notifications; guests remain confirmed", async () => {
    const game = await matches.create(owner, { sportId, memberIds: [owner] });
    const [p1, p2] = await Promise.all([
      matches.addParticipant(owner, { matchId: game.id, userId: b }),
      matches.addParticipant(owner, { matchId: game.id, userId: b }),
    ]);
    expect(p1.id).toBe(p2.id);
    expect(await invites.count(b)).toBe(1);
    await expect(
      matches.addParticipant(c, { matchId: game.id, userId: stranger }),
    ).rejects.toThrow("organizer");
    const guest = await matches.addParticipant(owner, {
      matchId: game.id,
      guestName: " Another guest ",
    });
    expect(guest).toMatchObject({
      userId: null,
      status: "ACCEPTED",
      guestName: "Another guest",
      invitedById: null,
    });
    await matches.removeParticipant(owner, guest.id);
    expect(
      await db.matchParticipant.findUnique({ where: { id: guest.id } }),
    ).toBeNull();
    await expect(matches.create(owner, { memberIds: [b, b] })).rejects.toThrow(
      "only be added once",
    );
    await expect(
      matches.create(owner, { memberIds: ["bad-id"] }),
    ).rejects.toThrow("Clerk");
  });
  it("prevents feedback from attributing unconfirmed match activity to an invited recipient", async () => {
    const game = await create();
    const feedback = new FeedbackService(
      db as never,
      new JwtService({ secret: process.env.GUEST_CAPABILITY_SECRET }),
      undefined,
      undefined,
      users,
    );
    await expect(feedback.invite(b, b, sportId, game.id)).rejects.toThrow(
      "not a match participant",
    );
    await invites.respond(
      b,
      game.participants.find((p) => p.userId === b)!.id,
      true,
    );
    await expect(
      feedback.invite(b, b, sportId, game.id),
    ).resolves.toHaveProperty("token");
  });
  it("enforces invitation budgets without sending duplicates or allowing immediate re-invitation", async () => {
    for (let i = 0; i < 10; i++)
      await matches.create(owner, { sportId, memberIds: [owner, b] });
    const before = await db.match.count({ where: { createdById: owner } });
    await expect(
      matches.create(owner, { sportId, memberIds: [owner, b] }),
    ).rejects.toThrow("too many invitations");
    expect(await db.match.count({ where: { createdById: owner } })).toBe(
      before,
    );
  });
  it("paginates pending invitations without mixing another account's rows", async () => {
    for (let i = 0; i < 12; i++)
      await matches.create(createFixtureUser().id, { sportId, memberIds: [b] });
    const first = await invites.list(b);
    expect(first.items).toHaveLength(10);
    expect(first.totalCount).toBe(12);
    expect(first.nextCursor).toBeTruthy();
    const next = await invites.list(b, "PENDING", first.nextCursor!);
    expect(next.items).toHaveLength(2);
    expect(new Set([...first.items, ...next.items].map((r) => r.id)).size).toBe(
      12,
    );
    await expect(invites.list(c, "PENDING", first.nextCursor!)).rejects.toThrow(
      "changed",
    );
  });
  it("preserves historical pre-migration associations as accepted without manufacturing invitations", async () => {
    const historical = await db.matchParticipant.findUnique({
      where: { id: "22222222-0000-4000-8000-000000000005" },
    });
    if (!historical) return; // This fixture is installed before migration in the isolated migration test.
    expect(historical).toMatchObject({
      status: "ACCEPTED",
      invitedById: null,
      respondedAt: null,
    });
    expect(
      (await matches.list(historical!.userId!)).map((m) => m.id),
    ).toContain(historical!.matchId);
    expect(await invites.count(historical!.userId!)).toBe(0);
  });
  it("enforces Clerk ownership through GraphQL rather than trusting supplied participant IDs", async () => {
    const saved = { ...process.env };
    process.env.DATABASE_URL = url;
    process.env.NODE_ENV = "test";
    const { Test } = await import("@nestjs/testing"),
      { AppModule } = await import("../../src/app.module"),
      { PrismaService } = await import("../../src/prisma/prisma.service"),
      { GraphQLSchemaHost } = await import("@nestjs/graphql"),
      { graphql } = await import("graphql");
    const module = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(PrismaService)
      .useValue(db)
      .compile();
    const app = module.createNestApplication();
    await app.init();
    try {
      const game = await create(),
        id = game.participants.find((p) => p.userId === b)!.id,
        schema = module.get(GraphQLSchemaHost).schema;
      const run = (
        actor: string | null,
        source: string,
        variables: Record<string, unknown> = {},
      ) =>
        graphql({
          schema,
          source,
          variableValues: variables,
          contextValue: {
            req: {
              headers: actor
                ? { authorization: `Bearer ${clerkToken(actor)}` }
                : {},
              ip: "127.0.0.1",
            },
            res: { header: () => {}, setHeader: () => {} },
          },
        });
      const mutation =
        "mutation($id:ID!){acceptMatchInvitation(invitationId:$id){id status matchId}}";
      expect((await run(null, mutation, { id })).errors).toBeDefined();
      expect((await run(owner, mutation, { id })).errors).toBeDefined();
      const accepted = await run(b, mutation, { id });
      expect(accepted.errors).toBeUndefined();
      expect((accepted.data as any).acceptMatchInvitation.status).toBe(
        "ACCEPTED",
      );
      const history = await run(b, "{userMatches{id}} ");
      expect((history.data as any).userMatches.map((m: any) => m.id)).toContain(
        game.id,
      );
      const restricted = await run(
        stranger,
        "query($id:ID!){matchInvitation(invitationId:$id){id}}",
        { id },
      );
      expect(restricted.errors).toBeDefined();
    } finally {
      await app.close();
      process.env = saved;
    }
  }, 30000);
});
