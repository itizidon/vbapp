import { ClerkUserService } from "../src/auth/clerk/users";
import { AuthResolver } from "../src/auth/auth.resolver";
import {
  createFixtureUser,
  fixtureClient,
  fixtureUsers,
  fixtureRole,
} from "./helpers/clerk-fixtures";
const db = () => ({
  $transaction: jest.fn(async (work) => work({ $executeRaw: jest.fn() })),
});
afterEach(() => jest.restoreAllMocks());
it("migrates heights and legacy age idempotently, preserving unknown metadata and roles", async () => {
  const u = createFixtureUser({ age: 28, heightCm: 172.72 });
  fixtureRole(u.id, "ADMIN");
  Object.assign(u.privateMetadata.bvbtips, { customPreference: "keep" });
  Object.assign(u.privateMetadata, { unrelated: { keep: true } });
  const service = new ClerkUserService(db() as never),
    writes = jest.spyOn(fixtureClient.users, "updateUserMetadata");
  expect(await service.migrateProfileFields(u.id, false)).toMatchObject({
    changed: true,
    birthDateMissing: true,
  });
  expect(writes).not.toHaveBeenCalled();
  await service.migrateProfileFields(u.id, true);
  const raw = fixtureUsers.get(u.id).privateMetadata;
  expect(raw).toMatchObject({
    unrelated: { keep: true },
    bvbtips: {
      role: "ADMIN",
      heightInches: 68,
      legacyAge: 28,
      customPreference: "keep",
    },
  });
  expect(raw.bvbtips).not.toHaveProperty("birthDate");
  expect(raw.bvbtips).not.toHaveProperty("age");
  expect(raw.bvbtips).not.toHaveProperty("heightCm");
  const n = writes.mock.calls.length;
  expect(await service.migrateProfileFields(u.id, true)).toMatchObject({
    changed: false,
  });
  expect(writes).toHaveBeenCalledTimes(n);
  const projected = await service.getCurrentUser(u.id);
  expect(projected).toMatchObject({
    age: null,
    birthDate: null,
    heightInches: 68,
  });
});
it("updates only the authenticated owner's allowed fields and clears legacy values after verification", async () => {
  const owner = createFixtureUser({ age: 28, heightCm: 180 }),
    other = createFixtureUser();
  fixtureRole(owner.id, "COACH");
  const service = new ClerkUserService(db() as never),
    resolver = new AuthResolver(service, {} as never);
  const before = JSON.stringify(fixtureUsers.get(other.id));
  const result = await resolver.updateMyVolleyballProfile(
    { id: owner.id } as never,
    {
      birthDate: "1998-06-15",
      heightInches: 68,
      userId: other.id,
      role: "ADMIN",
    } as never,
  );
  expect(result).toMatchObject({ birthDate: "1998-06-15", heightInches: 68 });
  expect(fixtureUsers.get(owner.id).privateMetadata.bvbtips.role).toBe("COACH");
  expect(fixtureUsers.get(owner.id).privateMetadata.bvbtips).not.toHaveProperty(
    "age",
  );
  expect(fixtureUsers.get(owner.id).privateMetadata.bvbtips).not.toHaveProperty(
    "legacyAge",
  );
  expect(fixtureUsers.get(owner.id).privateMetadata.bvbtips).not.toHaveProperty(
    "heightCm",
  );
  expect(JSON.stringify(fixtureUsers.get(other.id))).toBe(before);
  await expect(
    service.getPrivatePlayerProfile(other.id, owner.id),
  ).rejects.toThrow("private");
  const publicView = await service.getPublicPlayerProfile(owner.id);
  expect(publicView).not.toHaveProperty("birthDate");
  expect(publicView).not.toHaveProperty("age");
  expect(publicView).not.toHaveProperty("heightInches");
});
it("retains legacy fields if Clerk does not persist the canonical write", async () => {
  const u = createFixtureUser({ age: 28, heightCm: 180 }),
    service = new ClerkUserService(db() as never);
  const writes = jest
    .spyOn(fixtureClient.users, "updateUserMetadata")
    .mockImplementation(async () => u);
  await expect(
    service.updateMyVolleyballProfile(u.id, {
      birthDate: "1998-06-15",
      heightInches: 68,
    }),
  ).rejects.toThrow("Unable to save");
  expect(writes).toHaveBeenCalledTimes(1);
  expect(u.privateMetadata.bvbtips).toMatchObject({ age: 28, heightCm: 180 });
});
it("rejects invalid dates and height values before contacting Clerk", async () => {
  const u = createFixtureUser(),
    service = new ClerkUserService(db() as never),
    writes = jest.spyOn(fixtureClient.users, "updateUserMetadata");
  await expect(
    service.updateMyVolleyballProfile(u.id, {
      birthDate: "1998-02-30",
      heightInches: 68,
    }),
  ).rejects.toThrow("birth date");
  await expect(
    service.updateMyVolleyballProfile(u.id, {
      birthDate: "1998-06-15",
      heightInches: 68.5,
    }),
  ).rejects.toThrow("whole number");
  expect(writes).not.toHaveBeenCalled();
});
