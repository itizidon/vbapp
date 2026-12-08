// Deployment-local copy: Railway builds frontend/ without the backend source tree.
// Keep this policy identical to src/common/player-profile.ts.
// test/player-profile-policy-parity.spec.ts checks parity across the two packages.
/** Shared, dependency-free calendar and height policy. All calendar dates use UTC.
 * February 29 birthdays advance on March 1 in non-leap years. */
export const PROFILE_LIMITS = {
  minAge: 13,
  maxAge: 120,
  minHeightInches: 20,
  maxHeightInches: 118,
} as const;
export type ProfileLimits = { [K in keyof typeof PROFILE_LIMITS]: number };
export function utcCalendarDate(now: Date = new Date()): string {
  return now.toISOString().slice(0, 10);
}
function calendarParts(value: unknown): [number, number, number] | null {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value))
    return null;
  const [y, m, d] = value.split("-").map(Number);
  const leap = y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0);
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return y >= 1 && m >= 1 && m <= 12 && d >= 1 && d <= days[m - 1]
    ? [y, m, d]
    : null;
}
export function validateBirthDate(
  value: unknown,
  asOf: string = utcCalendarDate(),
): value is string {
  return (
    !!calendarParts(value) && !!calendarParts(asOf) && (value as string) <= asOf
  );
}
export function calculateAge(
  birthDate: unknown,
  asOf: string | Date = new Date(),
): number | null {
  const today = asOf instanceof Date ? utcCalendarDate(asOf) : asOf;
  if (!validateBirthDate(birthDate, today)) return null;
  const [y, m, d] = calendarParts(birthDate)!;
  const [ty, tm, td] = calendarParts(today)!;
  return ty - y - (tm < m || (tm === m && td < d) ? 1 : 0);
}
export function validHeightInches(
  value: unknown,
  limits: ProfileLimits = PROFILE_LIMITS,
): value is number {
  return (
    typeof value === "number" &&
    Number.isSafeInteger(value) &&
    value >= limits.minHeightInches &&
    value <= limits.maxHeightInches
  );
}
export function feetAndInchesToTotalInches(
  feet: number,
  inches: number,
  limits: ProfileLimits = PROFILE_LIMITS,
): number {
  if (
    !Number.isSafeInteger(feet) ||
    feet < 0 ||
    !Number.isSafeInteger(inches) ||
    inches < 0 ||
    inches > 11
  )
    throw Error("Enter whole feet and inches from 0 to 11.");
  const total = feet * 12 + inches;
  if (!validHeightInches(total, limits))
    throw Error(
      `Height must be between ${limits.minHeightInches} and ${limits.maxHeightInches} total inches.`,
    );
  return total;
}
export function totalInchesToFeetAndInches(value: number) {
  if (!Number.isSafeInteger(value) || value < 0)
    throw Error("Height must be a non-negative whole number of inches.");
  return { feet: Math.floor(value / 12), inches: value % 12 };
}
export function centimetersToRoundedInches(value: unknown): number | null {
  if (
    typeof value !== "number" ||
    !Number.isFinite(value) ||
    value < 50 ||
    value > 300
  )
    return null;
  const total = Math.round(value / 2.54);
  return validHeightInches(total) ? total : null;
}
export function validatePlayerProfile(
  input: { birthDate: unknown; heightInches: unknown },
  asOf = utcCalendarDate(),
  limits: ProfileLimits = PROFILE_LIMITS,
) {
  const age = calculateAge(input.birthDate, asOf);
  if (age === null)
    throw Error("Enter a valid birth date that is not in the future.");
  if (age < limits.minAge || age > limits.maxAge)
    throw Error(
      `Players must be between ${limits.minAge} and ${limits.maxAge} years old.`,
    );
  if (!validHeightInches(input.heightInches, limits))
    throw Error(
      `Height must be a whole number between ${limits.minHeightInches} and ${limits.maxHeightInches} inches.`,
    );
  return {
    birthDate: input.birthDate as string,
    heightInches: input.heightInches,
  };
}
export function formatHeight(value: number | null | undefined) {
  if (!validHeightInches(value)) return "Height not set";
  const { feet, inches } = totalInchesToFeetAndInches(value);
  return `${feet}′${inches}″`;
}
