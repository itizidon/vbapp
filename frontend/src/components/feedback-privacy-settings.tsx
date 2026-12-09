"use client";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { gql } from "@/lib/api";
import { useUser } from "@/lib/hooks";
import { Pending } from "./common";
import { Button } from "./ui/button";
export const feedbackPrivacyFields =
  "showApprovedFeedback showPublicSkillRatings allowAiAnalysisOfReceivedFeedback allowAiAnalysisOfWrittenFeedback updatedAt";
export type Preferences = {
  showApprovedFeedback: boolean;
  showPublicSkillRatings: boolean;
  allowAiAnalysisOfReceivedFeedback: boolean;
  allowAiAnalysisOfWrittenFeedback: boolean;
  updatedAt: string | null;
};
export const feedbackPrivacyGroups = [
  {
    title: "Visibility",
    items: [
      {
        key: "showApprovedFeedback",
        label: "Show approved feedback about me",
        description:
          "Allow other people who can view my matches to see feedback comments about me that I've approved.",
      },
      {
        key: "showPublicSkillRatings",
        label: "Show my skill ratings publicly",
        description:
          "Display my aggregate volleyball skill ratings on my public profile.",
      },
    ],
  },
  {
    title: "AI Coaching",
    items: [
      {
        key: "allowAiAnalysisOfReceivedFeedback",
        label: "Allow AI to analyze feedback about me",
        description:
          "Use eligible feedback about me with external AI services to generate private coaching insights and drill recommendations.",
      },
      {
        key: "allowAiAnalysisOfWrittenFeedback",
        label: "Allow AI to analyze feedback I write",
        description:
          "Use my written feedback with external AI services to help provide coaching insights to the players receiving it.",
      },
    ],
  },
] as const;
export function FeedbackPrivacySettingsSection() {
  const user = useUser(),
    client = useQueryClient(),
    key = ["feedback-privacy-preferences", user.data?.me.id];
  const query = useQuery({
    queryKey: key,
    enabled: !!user.data?.me.id,
    queryFn: () =>
      gql<{ myFeedbackPrivacyPreferences: Preferences }>(
        `{myFeedbackPrivacyPreferences{${feedbackPrivacyFields}}}`,
      ),
    staleTime: 0,
    refetchOnWindowFocus: "always",
  });
  const statusKey = ["coaching-privacy-status", user.data?.me.id];
  const status = useQuery({
    queryKey: statusKey,
    enabled: !!user.data?.me.id,
    queryFn: () =>
      gql<{
        myCoachingPrivacyStatus: {
          code: string;
          message: string;
          canReapplySavedChoices: boolean;
        };
      }>(`{myCoachingPrivacyStatus{code message canReapplySavedChoices}}`),
    staleTime: 0,
    refetchOnWindowFocus: "always",
    retry: false,
  });
  type Choices = Omit<Preferences, "updatedAt">;
  const save = useMutation({
    mutationFn: (
      change: (
        { name: keyof Choices; value: boolean } | { choices: Choices }
      ) & { requestId: string },
    ) =>
      gql<{ updateFeedbackPrivacyPreferences: Preferences }>(
        `mutation Privacy($input:UpdateFeedbackPrivacyPreferencesInput!){updateFeedbackPrivacyPreferences(input:$input){${feedbackPrivacyFields}}}`,
        {
          input: {
            ...("choices" in change
              ? change.choices
              : { [change.name]: change.value }),
            requestId: change.requestId,
          },
        },
      ),
    onSuccess: async (data) => {
      void client.invalidateQueries({ queryKey: statusKey });
      client.setQueryData(key, {
        myFeedbackPrivacyPreferences: data.updateFeedbackPrivacyPreferences,
      });
      for (const prefix of [
        "coach-profile",
        "coach-messages",
        "coach-conversations",
        "public-player-ratings",
        "shared-match-comments",
      ])
        client.removeQueries({ queryKey: [prefix] });
      void client.invalidateQueries({
        queryKey: ["feedback-privacy-notice", user.data?.me.id],
      });
      await Promise.all(
        ["me", "feedback", "submitted-feedback", "approvals"].map((prefix) =>
          client.invalidateQueries({ queryKey: [prefix] }),
        ),
      );
    },
    onError: () => {
      void status.refetch();
      void query.refetch();
    },
  });
  return (
    <section id="feedback-privacy" className="panel space-y-5">
      <h2>Feedback &amp; Privacy</h2>
      <p className="subtle text-sm">
        Approval, visibility and external AI processing are separate choices.
        These optional permissions start off. Internal player ratings continue
        to work regardless of these switches.
      </p>
      {query.isPending ? (
        <Pending label="Loading privacy settings…" />
      ) : query.error ? (
        <div role="alert">
          <p>Could not load privacy settings.</p>
          <Button onClick={() => query.refetch()}>Retry</Button>
        </div>
      ) : (
        query.data &&
        feedbackPrivacyGroups.map((group) => (
          <fieldset key={group.title} className="space-y-4">
            <legend className="mb-3 font-semibold">{group.title}</legend>
            {group.items.map((item) => (
              <label
                key={item.key}
                className="flex items-start justify-between gap-5 rounded-xl border border-border p-4"
              >
                <span>
                  <span className="block font-semibold">{item.label}</span>
                  <span className="subtle block text-sm">
                    {item.description}
                  </span>
                </span>
                <input
                  type="checkbox"
                  role="switch"
                  aria-label={item.label}
                  className="mt-1 h-5 w-5 shrink-0"
                  checked={query.data.myFeedbackPrivacyPreferences[item.key]}
                  disabled={save.isPending || query.isFetching}
                  onChange={(e) =>
                    save.mutate({
                      name: item.key,
                      value: e.target.checked,
                      requestId: crypto.randomUUID(),
                    })
                  }
                />
              </label>
            ))}
          </fieldset>
        ))
      )}
      <p className="subtle text-sm">
        Sharing comments applies to future eligible approvals with the author’s
        separate sharing permission. Previously private comments stay private.
        Turning sharing off hides shared comments; turning it back on restores
        only comments already authorized for sharing.
      </p>
      <p className="subtle text-sm">
        AI requires both the recipient’s and registered author’s permission,
        plus applicable review permissions. Changing an AI setting restricts
        affected saved insights; it does not delete reviews or rating history.
        External processing is unavailable for minors or accounts with an
        unknown age. A request already sent to a provider cannot be recalled.
      </p>
      {status.data?.myCoachingPrivacyStatus && (
        <div
          className="space-y-2 rounded-xl border border-border p-4"
          aria-label="Coaching privacy status"
        >
          <p role="status" className="text-sm">
            {status.data.myCoachingPrivacyStatus.message}
          </p>
          {status.data.myCoachingPrivacyStatus.canReapplySavedChoices &&
            query.data && (
              <Button
                type="button"
                variant="outline"
                disabled={save.isPending || query.isFetching}
                onClick={() => {
                  const preferences = query.data!.myFeedbackPrivacyPreferences;
                  save.mutate({
                    choices: {
                      showApprovedFeedback: preferences.showApprovedFeedback,
                      showPublicSkillRatings:
                        preferences.showPublicSkillRatings,
                      allowAiAnalysisOfReceivedFeedback:
                        preferences.allowAiAnalysisOfReceivedFeedback,
                      allowAiAnalysisOfWrittenFeedback:
                        preferences.allowAiAnalysisOfWrittenFeedback,
                    },
                    requestId: crypto.randomUUID(),
                  });
                }}
              >
                Apply saved choices
              </Button>
            )}
        </div>
      )}
      {status.error && (
        <p className="subtle text-sm">
          Coaching privacy status could not be checked.{" "}
          <button
            type="button"
            className="underline"
            onClick={() => void status.refetch()}
          >
            Retry status check
          </button>
        </p>
      )}
      {save.isPending && <Pending label="Saving privacy settings…" />}
      {save.error && (
        <div>
          <p role="alert">{save.error.message}</p>
          <Button
            variant="outline"
            disabled={save.isPending}
            onClick={() => {
              if (save.variables) save.mutate(save.variables);
            }}
          >
            Retry saving this preference
          </Button>
        </div>
      )}
      {save.isSuccess && !save.isPending && (
        <p role="status">Privacy settings saved.</p>
      )}
      <Link className="underline" href="/privacy">
        Privacy Policy
      </Link>
    </section>
  );
}
