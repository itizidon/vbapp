import {
  calculateAge,
  centimetersToRoundedInches,
  validHeightInches,
  validateBirthDate,
} from "../../common/player-profile";
export function profileFieldPlan(raw: Record<string, unknown>) {
  const issues: string[] = [];
  const birthDate = validateBirthDate(raw.birthDate) ? raw.birthDate : null;
  if (raw.birthDate != null && !birthDate) issues.push("INVALID_BIRTH_DATE");
  const oldAge = (n: unknown): n is number =>
    typeof n === "number" && Number.isInteger(n) && n >= 13 && n <= 120;
  const legacyAge = birthDate
    ? null
    : oldAge(raw.legacyAge)
      ? raw.legacyAge
      : oldAge(raw.age)
        ? raw.age
        : null;
  if (
    (raw.age != null && !oldAge(raw.age)) ||
    (raw.legacyAge != null && !oldAge(raw.legacyAge))
  )
    issues.push("INVALID_LEGACY_AGE");
  if (oldAge(raw.age) && oldAge(raw.legacyAge) && raw.age !== raw.legacyAge)
    issues.push("CONFLICTING_LEGACY_AGES");
  let heightInches = validHeightInches(raw.heightInches)
    ? raw.heightInches
    : null;
  if (raw.heightInches != null && heightInches === null)
    issues.push("INVALID_HEIGHT_INCHES");
  const cm = centimetersToRoundedInches(raw.heightCm);
  if (raw.heightCm != null && cm === null)
    issues.push("INVALID_LEGACY_HEIGHT_CM");
  if (heightInches !== null && cm !== null && heightInches !== cm)
    issues.push("CONFLICTING_HEIGHTS_CANONICAL_PRESERVED");
  if (heightInches === null) heightInches = cm;
  if (raw.height != null) issues.push("UNKNOWN_HEIGHT_UNIT_PRESERVED");
  const patch: Record<string, unknown> = {};
  if (heightInches !== null && raw.heightInches !== heightInches)
    patch.heightInches = heightInches;
  if (legacyAge !== null && raw.legacyAge !== legacyAge)
    patch.legacyAge = legacyAge;
  // Cleanup is a separate write, only after the canonical/legacy replacement has been read back and verified.
  const cleanup: Record<string, null> = {};
  if (birthDate || (legacyAge !== null && raw.age === legacyAge)) {
    if ("age" in raw) cleanup.age = null;
  }
  if (birthDate && "legacyAge" in raw) cleanup.legacyAge = null;
  if (heightInches !== null && "heightCm" in raw) cleanup.heightCm = null;
  return {
    birthDate,
    heightInches,
    legacyAge,
    age: calculateAge(birthDate),
    issues,
    patch,
    cleanup,
    changed: Object.keys(patch).length > 0 || Object.keys(cleanup).length > 0,
  };
}
export function rawProfile(user: {
  privateMetadata: Record<string, unknown>;
}): Record<string, unknown> {
  const raw = user.privateMetadata.bvbtips;
  return raw && typeof raw === "object" && !Array.isArray(raw)
    ? (raw as Record<string, unknown>)
    : {};
}
/** Only this allowlisted projection may be sent to the coaching model; never include a birthday. */
export function coachingProfile(user: {
  privateMetadata: Record<string, unknown>;
}) {
  const raw = rawProfile(user),
    fields = profileFieldPlan(raw);
  const a = raw.assessment as
    { overallLevel?: unknown; ratings?: unknown } | undefined;
  return {
    age: fields.age,
    heightInches: fields.heightInches,
    overallLevel: ["B", "BB", "A", "AA", "OPEN"].includes(
      String(a?.overallLevel),
    )
      ? (a!.overallLevel as string)
      : null,
    selfAssessment: Array.isArray(a?.ratings)
      ? a.ratings
          .slice(0, 10)
          .flatMap((r: any) =>
            typeof r?.skillId === "string" &&
            /^[0-9a-f-]{36}$/i.test(r.skillId) &&
            Number.isInteger(r.rating) &&
            r.rating >= 1 &&
            r.rating <= 5
              ? [{ skillId: r.skillId as string, rating: r.rating as number }]
              : [],
          )
      : [],
  };
}
