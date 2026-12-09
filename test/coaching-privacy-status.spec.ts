import { FeedbackPrivacyPolicyService } from "../src/privacy/policy";
import { FeedbackPrivacyPreferencesResolver } from "../src/privacy/resolver";
import { DEFAULT_FEEDBACK_PRIVACY } from "../src/privacy/preferences";
function fixture() {
  const user = {
    privateMetadata: {
      bvbtips: {
        version: 1,
        role: "PLAYER",
        birthDate: "1990-06-15" as string | null,
      },
      feedbackPrivacy: {
        version: 1,
        ...DEFAULT_FEEDBACK_PRIVACY,
        allowAiAnalysisOfReceivedFeedback: true,
      },
    },
  };
  const users: any = { getUserById: jest.fn(async () => user) };
  const db: any = {
    privacyPreferenceEvent: { findFirst: jest.fn(async () => null) },
    $queryRaw: jest.fn(async () => [{ blocked: false }]),
  };
  return {
    user,
    users,
    db,
    policy: new FeedbackPrivacyPolicyService(db, users),
  };
}
it("explains the checked-in-Clerk but absent-SQL-permission rollout state without granting permission", async () => {
  const { policy, users, db, user } = fixture();
  const before = JSON.stringify(user);
  expect(await policy.coachingStatus("user_owner")).toMatchObject({
    code: "SYNC_REQUIRED",
    canReapplySavedChoices: true,
  });
  expect(users.getUserById).toHaveBeenCalledWith("user_owner", true);
  expect(db.privacyPreferenceEvent.findFirst).toHaveBeenCalledWith(
    expect.objectContaining({
      where: {
        clerkUserId: "user_owner",
        preferenceKey: "allowAiAnalysisOfReceivedFeedback",
      },
    }),
  );
  expect(JSON.stringify(user)).toBe(before);
  expect(db.$queryRaw).not.toHaveBeenCalled();
});
it.each(["PENDING", "FAILED"])(
  "reports an unfinished %s save even though the desired Clerk switch is true",
  async (status) => {
    const { policy, db } = fixture();
    db.privacyPreferenceEvent.findFirst.mockResolvedValue({
      status,
      newValue: true,
    });
    expect(await policy.coachingStatus("user_owner")).toMatchObject({
      code: "SAVE_INCOMPLETE",
      canReapplySavedChoices: true,
    });
  },
);
it("does not import a live metadata opt-in over an applied SQL denial", async () => {
  const { policy, db } = fixture();
  db.privacyPreferenceEvent.findFirst.mockResolvedValue({
    status: "APPLIED",
    newValue: false,
  });
  expect((await policy.coachingStatus("user_owner")).code).toBe(
    "SYNC_REQUIRED",
  );
});
it.each([
  [null, "AGE_REQUIRED"],
  ["2013-01-01", "UNDERAGE"],
])(
  "explains age eligibility for %s without bypassing it",
  async (birthDate, code) => {
    const { policy, user, db } = fixture();
    user.privateMetadata.bvbtips.birthDate = birthDate;
    expect(await policy.coachingStatus("user_owner")).toMatchObject({
      code,
      canReapplySavedChoices: false,
    });
    expect(db.privacyPreferenceEvent.findFirst).not.toHaveBeenCalled();
  },
);
it("distinguishes an actual opt-out and service failures", async () => {
  const { policy, user, users } = fixture();
  user.privateMetadata.feedbackPrivacy.allowAiAnalysisOfReceivedFeedback = false;
  expect((await policy.coachingStatus("user_owner")).code).toBe("DISABLED");
  users.getUserById.mockRejectedValue(Error("Clerk unavailable"));
  expect(await policy.coachingStatus("user_owner")).toMatchObject({
    code: "UNAVAILABLE",
    canReapplySavedChoices: false,
  });
});
it("requires a completed own audit and reports incomplete contributor updates without granting their consent", async () => {
  const { policy, db } = fixture();
  db.privacyPreferenceEvent.findFirst.mockResolvedValue({
    status: "APPLIED",
    newValue: true,
  });
  expect((await policy.coachingStatus("user_owner")).code).toBe("READY");
  db.$queryRaw.mockResolvedValue([{ blocked: true }]);
  expect(await policy.coachingStatus("user_owner")).toMatchObject({
    code: "REVIEWER_UPDATE_PENDING",
    canReapplySavedChoices: false,
  });
});
it("binds diagnostics to the authenticated user", () => {
  const service: any = { coachingStatus: jest.fn() };
  new FeedbackPrivacyPreferencesResolver(service).myCoachingPrivacyStatus({
    id: "user_owner",
  } as any);
  expect(service.coachingStatus).toHaveBeenCalledWith("user_owner");
});

it("profile and chat authorization preserve denial while exposing the recoverable reason", async () => {
  const { policy } = fixture();
  jest.spyOn(policy, "ensurePlayerCurrent").mockResolvedValue(false);
  await expect(policy.assertPlayerCurrent("user_owner")).rejects.toThrow(
    /Apply saved choices/,
  );
});
it("a diagnostic READY result never bypasses a failed authorization check", async () => {
  const { policy } = fixture();
  jest.spyOn(policy, "ensurePlayerCurrent").mockResolvedValue(false);
  jest
    .spyOn(policy, "coachingStatus")
    .mockResolvedValue({
      code: "READY",
      message: "ready",
      canReapplySavedChoices: false,
    });
  await expect(policy.assertPlayerCurrent("user_owner")).rejects.toThrow(
    /privacy state changed/,
  );
});
it("an authorized caller proceeds without extra diagnostic lookups", async () => {
  const { policy } = fixture();
  jest.spyOn(policy, "ensurePlayerCurrent").mockResolvedValue(true);
  const diagnostic = jest.spyOn(policy, "coachingStatus");
  await expect(
    policy.assertPlayerCurrent("user_owner"),
  ).resolves.toBeUndefined();
  expect(diagnostic).not.toHaveBeenCalled();
});
