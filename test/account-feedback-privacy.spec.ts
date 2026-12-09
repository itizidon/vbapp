import { FeedbackPrivacyPreferencesService } from "../src/privacy/service";
import { FeedbackPrivacyPolicyService } from "../src/privacy/policy";
import {
  DEFAULT_FEEDBACK_PRIVACY,
  feedbackPreferences,
  feedbackPrivacyNotice,
} from "../src/privacy/preferences";
import {
  FeedbackPrivacyPreferencesResolver,
  UpdateFeedbackPrivacyPreferencesInput,
} from "../src/privacy/resolver";
import { validate } from "class-validator";
import { randomUUID } from "node:crypto";
const id = "user_privacyunit0001";
function setup() {
  let raw: any = {
    privateMetadata: {
      bvbtips: {
        version: 1,
        role: "ADMIN",
        birthDate: "1998-06-15",
        heightInches: 71,
      },
      extra: { keep: true },
    },
    publicMetadata: { bvbtips: { version: 1, isPublic: true } },
  };
  const events: any[] = [];
  const db: any = {
    privacyPreferenceEvent: {
      findMany: jest.fn(async ({ where }: any) => {
        if (where.requestId)
          return events.filter((e) => e.requestId === where.requestId);
        const seen = new Set<string>();
        return [...events].reverse().filter((e) => {
          if (
            seen.has(e.preferenceKey) ||
            !where.preferenceKey.in.includes(e.preferenceKey)
          )
            return false;
          seen.add(e.preferenceKey);
          return true;
        });
      }),
      createMany: jest.fn(async ({ data }: any) =>
        events.push(
          ...data.map((e: any) => ({ ...e, status: e.status ?? "PENDING" })),
        ),
      ),
      updateMany: jest.fn(async ({ where, data }: any) => {
        events
          .filter(
            (e) =>
              e.requestId === where.requestId &&
              (!where.status || e.status !== where.status.not),
          )
          .forEach((e) => Object.assign(e, data));
      }),
    },
  };
  const metadata = jest.fn(async (_id: string, { privateMetadata }: any) => {
    raw.privateMetadata = {
      ...raw.privateMetadata,
      ...privateMetadata,
      feedbackPrivacy: {
        ...raw.privateMetadata.feedbackPrivacy,
        ...privateMetadata.feedbackPrivacy,
      },
    };
    return raw;
  });
  const users: any = {
    getUserById: jest.fn(async () => raw),
    withPlayerLock: async (_id: string, work: any) => work(),
    invalidate: jest.fn(),
    client: () => ({ users: { updateUserMetadata: metadata } }),
  };
  return {
    db,
    users,
    events,
    metadata,
    raw,
    service: new FeedbackPrivacyPreferencesService(db, users),
  };
}
describe("account feedback preferences", () => {
  afterEach(() => jest.restoreAllMocks());
  it("does not translate legacy profile, per-review or unsafe consent into a new permission", () => {
    expect(
      feedbackPreferences({
        privateMetadata: {
          bvbtips: { aiCoachingEnabled: true },
          analyticsAllowed: true,
        },
      }),
    ).toMatchObject(DEFAULT_FEEDBACK_PRIVACY);
    expect(
      feedbackPreferences({
        privateMetadata: {
          feedbackPrivacy: { ...DEFAULT_FEEDBACK_PRIVACY, version: 2 },
        },
      }),
    ).toMatchObject(DEFAULT_FEEDBACK_PRIVACY);
  });
  it("strictly validates partial input and never accepts an actor ID/metadata namespace", async () => {
    const { service } = setup();
    await expect(
      service.update(id, { showApprovedFeedback: "true" } as any),
    ).rejects.toThrow();
    await expect(
      service.update(id, { userId: "other" } as any),
    ).rejects.toThrow();
    await expect(
      service.update(id, { showApprovedFeedback: null } as any),
    ).rejects.toThrow();
    const dto = Object.assign(new UpdateFeedbackPrivacyPreferencesInput(), {
      showPublicSkillRatings: 1,
    });
    expect((await validate(dto)).length).toBeGreaterThan(0);
  });
  it("writes one requested field with dedicated SDK API, leaves roles/profile untouched, persists and audits idempotently", async () => {
    const { service, metadata, raw, events } = setup(),
      requestId = randomUUID();
    const first = await service.update(id, {
      showApprovedFeedback: true,
      requestId,
    });
    expect(first).toMatchObject({
      ...DEFAULT_FEEDBACK_PRIVACY,
      showApprovedFeedback: true,
    });
    expect(raw.privateMetadata.bvbtips.role).toBe("ADMIN");
    expect(raw.privateMetadata.extra).toEqual({ keep: true });
    expect(metadata.mock.calls[0][1].privateMetadata).not.toHaveProperty(
      "bvbtips",
    );
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      status: "APPLIED",
      previousValue: false,
      newValue: true,
      clerkUserId: id,
    });
    expect(await service.get(id)).toMatchObject(first);
    await service.update(id, { showApprovedFeedback: true, requestId });
    expect(metadata).toHaveBeenCalledTimes(1);
    await expect(
      service.update(id, { showApprovedFeedback: false, requestId }),
    ).rejects.toThrow("Request ID");
  });
  it("patches only requested keys and preserves a previously saved independent switch", async () => {
    const { service, metadata } = setup();
    await service.update(id, { showApprovedFeedback: true });
    await service.update(id, { showPublicSkillRatings: true });
    expect(await service.get(id)).toMatchObject({
      showApprovedFeedback: true,
      showPublicSkillRatings: true,
    });
    expect(
      metadata.mock.calls[1][1].privateMetadata.feedbackPrivacy,
    ).not.toHaveProperty("showApprovedFeedback");
  });
  it("fails closed when Clerk fails and records an incomplete update instead of success", async () => {
    const { service, metadata, events } = setup();
    metadata.mockRejectedValue(new Error("Unavailable"));
    await expect(
      service.update(id, { showApprovedFeedback: true }),
    ).rejects.toThrow("Could not save");
    expect(events[0].status).toBe("FAILED");
  });
  it("does not report success if cleanup fails after Clerk saved; same request retries cleanup", async () => {
    const cleanup = jest
      .spyOn(FeedbackPrivacyPolicyService.prototype, "quarantineUser")
      .mockRejectedValueOnce(new Error("DB unavailable"))
      .mockResolvedValue();
    const { service, events } = setup(),
      requestId = randomUUID();
    await expect(
      service.update(id, {
        allowAiAnalysisOfReceivedFeedback: true,
        requestId,
      }),
    ).rejects.toThrow("cleanup is pending");
    expect(events[0].status).toBe("PENDING");
    await service.update(id, {
      allowAiAnalysisOfReceivedFeedback: true,
      requestId,
    });
    expect(events[0].status).toBe("APPLIED");
    expect(cleanup).toHaveBeenCalledTimes(2);
  });
  it("resolver uses verified actor identity", async () => {
    const service: any = { update: jest.fn(), get: jest.fn() },
      resolver = new FeedbackPrivacyPreferencesResolver(service);
    resolver.updateFeedbackPrivacyPreferences({ id } as any, {
      showApprovedFeedback: true,
    });
    expect(service.update).toHaveBeenCalledWith(id, {
      showApprovedFeedback: true,
    });
  });
});
describe("live privacy boundaries", () => {
  const row = {
    id: randomUUID(),
    recipientId: id,
    reviewerId: "user_privacyauthor0001",
  };
  function policy(receive: boolean, write: boolean) {
    const users: any = {
      getUserById: jest.fn(async (userId: string) => ({
        privateMetadata: {
          bvbtips: { version: 1, role: "PLAYER", birthDate: "1990-01-01" },
          feedbackPrivacy: {
            version: 1,
            policyVersion: "1",
            ...DEFAULT_FEEDBACK_PRIVACY,
            allowAiAnalysisOfReceivedFeedback: receive,
            allowAiAnalysisOfWrittenFeedback: write,
            updatedAt: new Date().toISOString(),
          },
        },
      })),
    };
    const db: any = { $queryRaw: jest.fn(async () => [{ eligible: true }]) };
    return { users, db, p: new FeedbackPrivacyPolicyService(db, users) };
  }
  it.each([
    [true, true, true],
    [true, false, false],
    [false, true, false],
    [false, false, false],
  ])(
    "recipient=%s author=%s -> eligible=%s",
    async (receive, write, eligible) => {
      const { p, users } = policy(receive, write);
      expect((await p.canAnalyzeFeedback(row)).eligible).toBe(eligible);
      expect(users.getUserById).toHaveBeenCalledWith(id, true);
    },
  );
  it("missing permission, missing account, provider failure and minors deny optional AI", async () => {
    const { p, users } = policy(true, true);
    users.getUserById.mockResolvedValue({ privateMetadata: {} });
    expect((await p.canAnalyzeFeedback(row)).eligible).toBe(false);
    users.getUserById.mockRejectedValue(new Error("Clerk 429"));
    expect((await p.canAnalyzeFeedback(row)).eligible).toBe(false);
    const other = policy(true, true);
    const person = await other.users.getUserById(id, true);
    person.privateMetadata.bvbtips.birthDate = "2012-01-01";
    other.users.getUserById.mockResolvedValue(person);
    expect((await other.p.canAnalyzeFeedback(row)).eligible).toBe(false);
  });
  it("guest consent is decided by existing SQL source rules, never missing account defaults", async () => {
    const { p, db } = policy(true, false);
    db.$queryRaw.mockResolvedValue([{ eligible: false }]);
    expect(
      (await p.canAnalyzeFeedback({ ...row, reviewerId: null })).eligible,
    ).toBe(false);
  });
  it("public aggregate visibility is independent of private owner calculations", async () => {
    const { p } = policy(false, false);
    expect(await p.canShowRatings(id, id)).toBe(true);
    expect(await p.canShowRatings("user_other0001", id)).toBe(false);
  });
});

describe("safe rollout and one-time notice", () => {
  afterEach(() => jest.restoreAllMocks());
  it("preserves a new explicit partial preference with null/missing timestamps while missing fields stay off", () => {
    expect(
      feedbackPreferences({
        privateMetadata: {
          feedbackPrivacy: {
            version: 1,
            showPublicSkillRatings: true,
            updatedAt: null,
          },
        },
      }),
    ).toMatchObject({
      ...DEFAULT_FEEDBACK_PRIVACY,
      showPublicSkillRatings: true,
      updatedAt: null,
    });
    expect(
      feedbackPreferences({
        privateMetadata: {
          feedbackPrivacy: { version: 1, showApprovedFeedback: true },
        },
      }),
    ).toMatchObject({
      ...DEFAULT_FEEDBACK_PRIVACY,
      showApprovedFeedback: true,
    });
  });
  it("offers one notice for missing state, preserves saved choices and re-prompts a new version without resetting them", () => {
    const raw: any = {
      privateMetadata: {
        feedbackPrivacy: { version: 1, showApprovedFeedback: true },
        feedbackPrivacyNotice: {
          version: 1,
          dismissedAt: new Date().toISOString(),
        },
      },
    };
    expect(feedbackPrivacyNotice(raw).shouldShow).toBe(false);
    const next = feedbackPrivacyNotice(raw, 2);
    expect(next.shouldShow).toBe(true);
    expect(next.preferences.showApprovedFeedback).toBe(true);
    expect(feedbackPrivacyNotice({ privateMetadata: {} }).shouldShow).toBe(
      true,
    );
  });
  it("Not Now persists across fresh service instances without preference writes or consent events", async () => {
    const { service, db, users, raw, metadata } = setup();
    raw.privateMetadata.feedbackPrivacy = {
      version: 1,
      showApprovedFeedback: true,
    };
    const before = JSON.stringify(raw.privateMetadata.feedbackPrivacy);
    const dismissed = await service.dismissNotice(id, 1);
    expect(dismissed.shouldShow).toBe(false);
    expect(dismissed.reviewedAt).toBeNull();
    expect(dismissed.dismissedAt).toEqual(expect.any(String));
    expect(JSON.stringify(raw.privateMetadata.feedbackPrivacy)).toBe(before);
    expect(db.privacyPreferenceEvent.createMany).not.toHaveBeenCalled();
    expect(metadata.mock.calls[0][1].privateMetadata).not.toHaveProperty(
      "feedbackPrivacy",
    );
    expect(
      (await new FeedbackPrivacyPreferencesService(db, users).notice(id))
        .shouldShow,
    ).toBe(false);
    await service.dismissNotice(id, 1);
    expect(metadata).toHaveBeenCalledTimes(1);
  });
  it("Save all OFF marks reviewed only after saving, without granting any purpose", async () => {
    jest
      .spyOn(FeedbackPrivacyPolicyService.prototype, "quarantineUser")
      .mockResolvedValue();
    const { service, events } = setup();
    await service.update(id, {
      ...DEFAULT_FEEDBACK_PRIVACY,
      reviewNoticeVersion: 1,
    });
    const notice = await service.notice(id);
    expect(notice.shouldShow).toBe(false);
    expect(notice.reviewedAt).toEqual(expect.any(String));
    expect(notice.preferences).toMatchObject(DEFAULT_FEEDBACK_PRIVACY);
    expect(events).toHaveLength(4);
    expect(events.every((e) => !e.newValue && e.status === "APPLIED")).toBe(
      true,
    );
  });
  it("rejects outdated notice versions before writing preferences or dismissal state", async () => {
    const { service, metadata } = setup();
    await expect(service.dismissNotice(id, 2)).rejects.toThrow("version");
    await expect(
      service.update(id, {
        showApprovedFeedback: true,
        reviewNoticeVersion: 2,
      }),
    ).rejects.toThrow("version");
    expect(metadata).not.toHaveBeenCalled();
  });
  it("does not mark reviewed on a failed save, and retries a failed acknowledgment idempotently", async () => {
    const { service, metadata, events } = setup(),
      requestId = randomUUID();
    const normal = metadata.getMockImplementation()!;
    metadata
      .mockImplementationOnce(normal)
      .mockRejectedValueOnce(new Error("Notice API unavailable"));
    await expect(
      service.update(id, {
        showApprovedFeedback: true,
        requestId,
        reviewNoticeVersion: 1,
      }),
    ).rejects.toThrow("acknowledgment");
    expect((await service.notice(id)).shouldShow).toBe(true);
    expect(events).toHaveLength(1);
    expect(events[0].status).toBe("APPLIED");
    await service.update(id, {
      showApprovedFeedback: true,
      requestId,
      reviewNoticeVersion: 1,
    });
    expect((await service.notice(id)).shouldShow).toBe(false);
    expect(events).toHaveLength(1);
  });
});

it("reviewing unchanged existing AI choices does not interrupt their processing or invalidate artifacts", async () => {
  const quarantine = jest
    .spyOn(FeedbackPrivacyPolicyService.prototype, "quarantineUser")
    .mockResolvedValue();
  try {
    const { service } = setup();
    await service.update(id, { allowAiAnalysisOfReceivedFeedback: true });
    expect(quarantine).toHaveBeenCalledTimes(1);
    await service.update(id, {
      ...DEFAULT_FEEDBACK_PRIVACY,
      allowAiAnalysisOfReceivedFeedback: true,
      reviewNoticeVersion: 1,
    });
    expect(quarantine).toHaveBeenCalledTimes(1);
    expect((await service.get(id)).allowAiAnalysisOfReceivedFeedback).toBe(
      true,
    );
  } finally {
    quarantine.mockRestore();
  }
});

it.each([
  "showApprovedFeedback", "showPublicSkillRatings", "allowAiAnalysisOfReceivedFeedback", "allowAiAnalysisOfWrittenFeedback",
] as const)("persists %s independently and can turn it off without changing other choices", async key => {
  const quarantine = jest.spyOn(FeedbackPrivacyPolicyService.prototype,"quarantineUser").mockResolvedValue();
  try {
    const { service, events } = setup();
    expect(await service.update(id, {[key]:true})).toMatchObject({...DEFAULT_FEEDBACK_PRIVACY,[key]:true});
    expect(events.at(-1)).toMatchObject({preferenceKey:key,newValue:true,status:"APPLIED"});
    expect(await service.update(id, {[key]:false})).toMatchObject(DEFAULT_FEEDBACK_PRIVACY);
    expect(events.at(-1)).toMatchObject({preferenceKey:key,newValue:false,status:"APPLIED"});
  } finally { quarantine.mockRestore(); }
});
