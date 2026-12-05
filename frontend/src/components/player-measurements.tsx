"use client";
import { useId } from "react";
import { calculateAge, PROFILE_LIMITS } from "@/lib/player-profile";
import { useCalendarDate } from "@/lib/use-calendar-date";
export function PlayerMeasurements({
  birthDate,
  feet,
  inches,
  onBirthDate,
  onFeet,
  onInches,
  birthdayMissing = false,
}: {
  birthDate: string;
  feet: string;
  inches: string;
  onBirthDate: (v: string) => void;
  onFeet: (v: string) => void;
  onInches: (v: string) => void;
  birthdayMissing?: boolean;
}) {
  const birthId = useId();
  const today = useCalendarDate(),
    age = calculateAge(birthDate, today);
  return (
    <div className="space-y-4">
      {birthdayMissing && (
        <div className="rounded-xl border border-primary/25 bg-primary/5 p-4 text-sm">
          <h2 className="font-semibold">Update your birthday</h2>
          <p>
            We previously stored your age as a number. To keep your age accurate
            as time passes, please enter your date of birth.
          </p>
          <p className="mt-2 subtle">
            Until then, your current age is unknown. You can return to update it
            later.
          </p>
        </div>
      )}
      <div className="field">
        <label htmlFor={birthId}>Date of birth</label>
        <input
          id={birthId}
          type="date"
          required
          value={birthDate}
          max={today}
          autoComplete="bday"
          onChange={(e) => onBirthDate(e.target.value)}
          aria-describedby={`${birthId}-help`}
        />
        <span id={`${birthId}-help`} className="subtle text-xs">
          Private.{" "}
          {age === null ? "Enter your actual birthday." : `Age ${age}.`} Players
          must be {PROFILE_LIMITS.minAge}–{PROFILE_LIMITS.maxAge}.
        </span>
      </div>
      <fieldset className="space-y-2">
        <legend className="text-sm font-semibold">Height</legend>
        <div className="grid grid-cols-2 gap-4">
          <label className="field">
            Feet
            <input
              type="number"
              inputMode="numeric"
              min={0}
              max={Math.floor(PROFILE_LIMITS.maxHeightInches / 12)}
              step={1}
              required
              value={feet}
              onChange={(e) => onFeet(e.target.value)}
            />
          </label>
          <label className="field">
            Inches
            <input
              type="number"
              inputMode="numeric"
              min={0}
              max={11}
              step={1}
              required
              value={inches}
              onChange={(e) => onInches(e.target.value)}
            />
          </label>
        </div>
        <p className="subtle text-xs">
          Use whole feet and inches. Inches must be between 0 and 11.
        </p>
      </fieldset>
    </div>
  );
}
