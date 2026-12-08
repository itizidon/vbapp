# Birth dates and heights in Clerk

Clerk remains the only current player-profile authority. There is no PostgreSQL User/profile model or new Prisma migration. Previously, numeric `age` and integer `heightCm` lived under `privateMetadata.bvbtips`. Private assessment data, roles and other preferences stay in that namespace.

Canonical values are `privateMetadata.bvbtips.birthDate` (a date-only `YYYY-MM-DD` string, absent when unknown) and `heightInches` (whole total inches, absent when unknown). API projections use `null` for missing values. Current age is calculated, never persisted. Full birthdays are returned only in authenticated owner responses, never player directory/public profile responses or AI requests. Public visibility does not publish either measurement.

## Calendar and units

The authoritative dependency-free utilities live in `src/common/player-profile.ts`. The separately deployable frontend contains the same policy in `frontend/src/lib/player-profile.ts`, with `test/player-profile-policy-parity.spec.ts` checking that the implementations stay identical. This avoids importing backend files that are absent from Railway builds rooted at `frontend/`. Current calendar date means **UTC**, independently of a browser's local timezone or daylight saving. Age compares the year, month and day, rather than elapsed milliseconds. February 29 birthdays advance on **March 1** in a non-leap year. Impossible dates and future dates are rejected. Account displays refresh at UTC midnight and when a background tab regains focus. The backend recalculates age on every owner-profile request.

`PROFILE_LIMITS` centrally configures ages 13–120 and heights 20–118 inches. The broad height interval retains the old 50–300 cm profile range after rounding. Validation functions also accept explicit alternate limits for controlled callers/tests. Feet and inches must be whole non-negative numbers; inches must be 0–11. `total = feet * 12 + inches`; display reverses this with integer division and remainder. Known centimeter values convert using `Math.round(cm / 2.54)`, so height may round to the nearest inch. Valid canonical inches always win over legacy centimeters. A generic `height` field has no proven unit and is preserved/reported, never guessed.

## Profile editing and API

Both onboarding and Account → Your player details collect a birthday and feet/inches. Existing users can postpone supplying their birthday and continue using their account; their current age is explicitly unknown. The account page explains why a numeric age cannot determine a birthday. Saving a birthday does not require recreating the account or changing its assessment, feedback, matches, training progress or ratings. Username/email/security remain managed by Clerk's existing controls.

`PlayerOnboardingInput` now requires `birthDate` and `heightInches` alongside the existing level/skill ratings. All callers and fictional fixtures have been updated. Deploy the matching frontend/backend release together. The new `updateMyVolleyballProfile(input: UpdateMyVolleyballProfileInput!)` mutation changes only those two fields, derives the account ID from the verified Clerk session, and leaves trusted roles and unrelated metadata untouched. It does not accept a target user ID. The owner-only `UserModel` adds birthday and inches; `age` remains a derived nullable field. For a transitional release, GraphQL `heightCm` remains a deprecated computed read projection; it is not stored or used in new forms.

Writes use Clerk's dedicated `updateUserMetadata` API and its deep-merge semantics. Legacy fields are removed via explicit null patches only after the replacements have been saved and read back successfully. Failed verification leaves legacy values available for retry. Unknown namespace/other metadata keys survive deep merge. Application writers and migration executions share the existing per-player advisory lock. Clerk 429 responses use bounded retries; other errors become a safe failure rather than exposing metadata.

## Existing metadata and manual migration

Read compatibility works before migration: valid birthdays/inches are preserved; legacy centimeters are projected as rounded inches. A numeric age never becomes a fabricated birthday or a purported current age. The migration stores a valid old number as `legacyAge` when birthday is absent, and removes `age` only after that value is confirmed persisted. When a real birthday is saved, both obsolete age fields are cleared after verification. Invalid values and conflicting measurements are reported by issue code, without logging birthdays or height values. Conflicting historical age values are retained for review. Missing birthdays remain missing.

Build the backend first. Preview your local Clerk instance:

```bash
pnpm build
node --env-file=.env dist/src/auth/clerk/profile-migration.js --all --dry-run
```

Apply locally only after reviewing the counts:

```bash
node --env-file=.env dist/src/auth/clerk/profile-migration.js --all --execute
```

For one account use `--player-id user_...` instead of `--all`. Pagination uses Clerk's `startingAfter` cursor and ascending creation order; `--batch-size 50` is the default (1–100 accepted). Reruns are idempotent and retry failed accounts. `--after user_...` resumes a reviewed all-users scan; if failures were reported, rerun the full scan to retry them rather than advancing past them. Both Clerk and its matching application database must be configured: the database is used only to check for unexpected legacy User tables and coordinate existing metadata locks. If a legacy PostgreSQL User table is detected, the command stops for the documented Clerk cutover/mapping procedure; it does not import or delete that data. Current installations have no such table.

For QA/production, use an administration terminal with that environment's backend variables (or a protected `--env-file PATH`). An explicit file conflicting with inherited Clerk/database credentials is rejected. Preview first:

```bash
pnpm clerk:profiles:migrate --all --dry-run
```

Production writes additionally require the **exact Clerk issuer hostname printed in preview**:

```bash
pnpm clerk:profiles:migrate --all --execute --allow-production --confirm-clerk-instance YOUR_PRODUCTION_CLERK_ISSUER_HOSTNAME
```

Do not reuse development/QA credentials. Do not put this migration in Build, Start or automatic Pre-deploy. Keep an appropriately protected export/backup of existing private metadata under your retention policy before a bulk production update. Coordinate dashboard/admin metadata edits during the run: app advisory locks cannot serialize external dashboard writers. No production migration or deployment is performed as part of implementation.

## AI and recommendation rules

The coaching request adds an allowlisted private context containing derived age (or null), explicit `heightInches`, level and current skill self-ratings. It excludes birthday, legacy age, roles and other private metadata. The model is told these are context for general practice suggestions, not performance evidence. Height is never substituted for standing reach, contact reach, jump ability or attack clearance.

Inspection found no prior age/height recommendation facts to migrate. Existing reach-in-centimeters rules remain unchanged. New numeric rule facts `age` and `heightInches` use the authorized owner's current profile. A temporary `heightCm` fact explicitly converts canonical inches to centimeters for legacy integrations; generic ambiguous `height` is not introduced. Unknown birthday produces an unknown age fact, never a legacy-age estimate. Internal rating calculations are unchanged.

References: [Clerk metadata deep merge and null removal](https://clerk.com/docs/reference/backend/user/update-user-metadata).
