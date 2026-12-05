"use client";
import { useState, useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { gql, USER_FIELDS } from "@/lib/api";
import type { User } from "@/lib/types";
import {
  calculateAge,
  formatHeight,
  feetAndInchesToTotalInches,
  totalInchesToFeetAndInches,
  validatePlayerProfile,
} from "@/lib/player-profile";
import { useCalendarDate } from "@/lib/use-calendar-date";
import { PlayerMeasurements } from "./player-measurements";
import { Button } from "./ui/button";
export function ProfileMeasurementSettings({ me }: { me: User }) {
  const today = useCalendarDate(),
    client = useQueryClient();
  const [birthDate, setBirthDate] = useState(me.birthDate ?? ""),
    [feet, setFeet] = useState(""),
    [inches, setInches] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [saved, setSaved] = useState(false);
  useEffect(() => {
    setBirthDate(me.birthDate ?? "");
    if (me.heightInches != null) {
      const h = totalInchesToFeetAndInches(me.heightInches);
      setFeet(String(h.feet));
      setInches(String(h.inches));
    }
  }, [me.birthDate, me.heightInches]);
  const age = calculateAge(me.birthDate, today);
  async function save(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setSaved(false);
    setBusy(true);
    try {
      if (!feet.trim() || !inches.trim())
        throw Error("Enter your height in feet and inches.");
      const input = validatePlayerProfile(
        {
          birthDate,
          heightInches: feetAndInchesToTotalInches(
            Number(feet),
            Number(inches),
          ),
        },
        today,
      );
      const result = await gql<{ updateMyVolleyballProfile: User }>(
        `mutation Profile($input:UpdateMyVolleyballProfileInput!){updateMyVolleyballProfile(input:$input){${USER_FIELDS}}}`,
        { input },
      );
      client.setQueryData(["me"], { me: result.updateMyVolleyballProfile });
      await client.invalidateQueries({ queryKey: ["me"] });
      setSaved(true);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="panel space-y-4">
      <h2>Your player details</h2>
      <p className="subtle">
        {age === null
          ? "Age unknown — add your birthday when you’re ready."
          : `Age ${age}`}{" "}
        · {formatHeight(me.heightInches)}
      </p>
      <form
        method="post"
        action="/api/auth/form"
        onSubmit={save}
        className="space-y-4"
      >
        <PlayerMeasurements
          birthDate={birthDate}
          feet={feet}
          inches={inches}
          onBirthDate={setBirthDate}
          onFeet={setFeet}
          onInches={setInches}
          birthdayMissing={!me.birthDate}
        />
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
        {saved && <p role="status">Player details saved.</p>}
        <Button disabled={busy}>
          {busy ? "Saving…" : "Save player details"}
        </Button>
      </form>
    </section>
  );
}
