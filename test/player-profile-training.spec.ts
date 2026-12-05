import { TrainingRecommendations } from "../src/training/recommendations.service";
import { validateConditions } from "../src/training/rules";
function service(raw: Record<string, unknown>, fact: string, value: number) {
  const db = {
    sport: { findUnique: jest.fn().mockResolvedValue({ id: "sport" }) },
    playerSkillProgress: { findMany: jest.fn().mockResolvedValue([]) },
    drillCompletion: { findMany: jest.fn().mockResolvedValue([]) },
    playerFeedbackAnalysisProfile: {
      findUnique: jest.fn().mockResolvedValue(null),
    },
    drill: {
      findMany: jest
        .fn()
        .mockResolvedValue([
          {
            id: "drill",
            rules: [
              {
                id: "rule",
                name: "Profile context",
                rationale: "test",
                effect: "BOOST",
                priority: 5,
                version: 1,
                conditions: { version: 1, root: { fact, op: "gte", value } },
              },
            ],
          },
        ]),
    },
  };
  const access = {
    owner: jest.fn(),
    users: {
      getUserById: jest
        .fn()
        .mockResolvedValue({
          privateMetadata: { bvbtips: { version: 1, role: "PLAYER", ...raw } },
        }),
    },
  };
  return new TrainingRecommendations(db as never, access as never, {} as never);
}
it("keeps legacy numeric age unknown in recommendation rules", async () => {
  const [result] = await service(
    { age: 99 },
    "age",
    20,
  ).getRecommendedDrillsForUser("owner", "owner");
  expect(result.evaluation[0].state).toBe("UNKNOWN");
  expect(result.score).toBe(0);
});
it("uses canonical inches and explicitly converts the compatibility cm fact", async () => {
  const [inches] = await service(
    { heightInches: 68, heightCm: 250 },
    "heightInches",
    68,
  ).getRecommendedDrillsForUser("owner", "owner");
  expect(inches.evaluation[0].state).toBe("MATCH");
  const [cm] = await service(
    { heightInches: 68, heightCm: 250 },
    "heightCm",
    200,
  ).getRecommendedDrillsForUser("owner", "owner");
  expect(cm.evaluation[0].state).toBe("NO_MATCH");
  const [reach] = await service(
    { heightInches: 68 },
    "attackReachCm",
    200,
  ).getRecommendedDrillsForUser("owner", "owner");
  expect(reach.evaluation[0].state).toBe("UNKNOWN");
});
it("supports numeric age/inches facts without exposing a birth-date rule", () => {
  expect(() =>
    validateConditions({
      version: 1,
      root: { fact: "heightInches", op: "gte", value: 68 },
    }),
  ).not.toThrow();
  expect(() =>
    validateConditions({
      version: 1,
      root: { fact: "birthDate", op: "eq", value: "1998-06-15" },
    }),
  ).toThrow();
});
