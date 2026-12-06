"use client";
import Link from "next/link";
import { useRef, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { gql } from "@/lib/api";
import { Button } from "./ui/button";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from "./ui/dialog";
import {
  feedbackPrivacyFields,
  feedbackPrivacyGroups,
  type Preferences,
} from "./feedback-privacy-settings";
const SUPPORTED_NOTICE_VERSION = 1;
type Notice = {
  version: number;
  reviewedAt: string | null;
  dismissedAt: string | null;
  shouldShow: boolean;
  preferences: Preferences;
};
const noticeFields = `version reviewedAt dismissedAt shouldShow preferences{${feedbackPrivacyFields}}`;
const privateChoices = {
  showApprovedFeedback: false,
  showPublicSkillRatings: false,
  allowAiAnalysisOfReceivedFeedback: false,
  allowAiAnalysisOfWrittenFeedback: false,
};
type Choices = typeof privateChoices;
export function FeedbackPrivacyNotice({ userId }: { userId: string }) {
  const client = useQueryClient(),
    key = ["feedback-privacy-notice", userId];
  const query = useQuery({
    queryKey: key,
    queryFn: () =>
      gql<{ myFeedbackPrivacyNotice: Notice }>(
        `{myFeedbackPrivacyNotice{${noticeFields}}}`,
      ),
    staleTime: 0,
    refetchOnWindowFocus: "always",
    retry: false,
  });
  const [closedVersion, setClosedVersion] = useState<number | null>(null),
    [success, setSuccess] = useState(false);
  const dismiss = useMutation({
    mutationFn: (version: number) =>
      gql<{ dismissFeedbackPrivacyNotice: Notice }>(
        `mutation DismissPrivacy($version:Int!){dismissFeedbackPrivacyNotice(version:$version){${noticeFields}}}`,
        { version },
      ),
    onSuccess: (data) => {
      client.setQueryData(key, {
        myFeedbackPrivacyNotice: data.dismissFeedbackPrivacyNotice,
      });
    },
    retry: false,
  });
  const notice = query.data?.myFeedbackPrivacyNotice;
  const notNow = () => {
    if (!notice) return;
    setClosedVersion(notice.version);
    dismiss.mutate(notice.version);
  };
  const saved = (preferences: Preferences) => {
    if (notice) setClosedVersion(notice.version);
    setSuccess(true);
    client.setQueryData(["feedback-privacy-preferences", userId], {
      myFeedbackPrivacyPreferences: preferences,
    });
    if (notice)
      client.setQueryData(key, {
        myFeedbackPrivacyNotice: { ...notice, shouldShow: false, preferences },
      });
    for (const prefix of [
      "me",
      "feedback-privacy-notice",
      "public-player-ratings",
      "shared-match-comments",
      "coach-profile",
      "coach-conversations",
      "coach-messages",
    ])
      void client.invalidateQueries({ queryKey: [prefix] });
  };
  return (
    <>
      {query.error && (
        <aside className="panel m-4 space-y-2" role="status">
          <p>
            The privacy settings notice could not be loaded. Your saved choices
            remain in effect.
          </p>
          <Button variant="outline" onClick={() => query.refetch()}>
            Retry privacy notice
          </Button>
        </aside>
      )}
      {dismiss.isError && (
        <aside className="panel m-4 space-y-2" role="alert">
          <p>
            Your dismissal could not be saved. No privacy preferences were
            changed. You can continue using BVBTips and retry saving the
            dismissal.
          </p>
          <Button
            variant="outline"
            disabled={dismiss.isPending}
            onClick={() => dismiss.mutate(notice?.version ?? 1)}
          >
            Retry saving dismissal
          </Button>
        </aside>
      )}
      {success && (
        <p className="sr-only" role="status">
          Privacy preferences saved.
        </p>
      )}
      {notice?.shouldShow && notice.version !== SUPPORTED_NOTICE_VERSION && (
        <aside className="panel m-4 space-y-2" role="status">
          <p>
            Privacy settings have changed. Refresh BVBTips to review the latest
            notice.
          </p>
          <Button variant="outline" onClick={() => window.location.reload()}>
            Refresh BVBTips
          </Button>
        </aside>
      )}
      {notice?.shouldShow &&
        notice.version === SUPPORTED_NOTICE_VERSION &&
        closedVersion !== notice.version && (
          <PrivacyChoiceDialog
            key={`${userId}:${notice.version}`}
            notice={notice}
            onDismiss={notNow}
            onSaved={saved}
          />
        )}
    </>
  );
}
function PrivacyChoiceDialog({
  notice,
  onDismiss,
  onSaved,
}: {
  notice: Notice;
  onDismiss: () => void;
  onSaved: (preferences: Preferences) => void;
}) {
  const [choices, setChoices] = useState<Choices>(() => ({
      ...privateChoices,
      ...Object.fromEntries(
        Object.keys(privateChoices).map((k) => [
          k,
          notice.preferences[k as keyof Choices],
        ]),
      ),
    })),
    [confirmPrivate, setConfirmPrivate] = useState(false);
  const lock = useRef(false);
  const save = useMutation({
    mutationFn: (
      input: Choices & { requestId: string; reviewNoticeVersion: number },
    ) =>
      gql<{ updateFeedbackPrivacyPreferences: Preferences }>(
        `mutation ReviewPrivacy($input:UpdateFeedbackPrivacyPreferencesInput!){updateFeedbackPrivacyPreferences(input:$input){${feedbackPrivacyFields}}}`,
        { input },
      ),
    onSuccess: (data) => onSaved(data.updateFeedbackPrivacyPreferences),
    onSettled: () => {
      lock.current = false;
    },
    retry: false,
  });
  const submit = (selected: Choices) => {
    if (lock.current) return;
    lock.current = true;
    save.mutate({
      ...selected,
      requestId: crypto.randomUUID(),
      reviewNoticeVersion: notice.version,
    });
  };
  const enabled = Object.keys(privateChoices).some(
    (k) => notice.preferences[k as keyof Choices],
  );
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !lock.current) onDismiss();
      }}
    >
      <DialogContent
        className="max-w-2xl space-y-5"
        closeLabel="Not now — dismiss privacy notice"
      >
        <DialogTitle className="pr-10 text-xl sm:text-2xl">
          Choose How BVBTips Uses Your Feedback
        </DialogTitle>
        <DialogDescription>
          Your existing feedback, matches, and skill ratings are still saved.
          Optional sharing and external AI processing are off unless you have
          explicitly enabled them. Your saved choices are shown below. You can
          change them at any time in Account Settings.
        </DialogDescription>
        {feedbackPrivacyGroups.map((group) => (
          <fieldset
            key={group.title}
            disabled={save.isPending}
            className="space-y-3"
          >
            <legend className="mb-2 font-semibold">{group.title}</legend>
            {group.items.map((item) => (
              <label
                key={item.key}
                className="flex items-start justify-between gap-4 rounded-xl border border-border p-3"
              >
                <span>
                  <span className="block font-semibold text-sm">
                    {item.label}
                  </span>
                  <span className="subtle block text-sm">
                    {item.description}
                  </span>
                </span>
                <input
                  role="switch"
                  type="checkbox"
                  className="mt-1 h-5 w-5 shrink-0"
                  aria-label={item.label}
                  checked={choices[item.key]}
                  onChange={(e) =>
                    setChoices((old) => ({
                      ...old,
                      [item.key]: e.target.checked,
                    }))
                  }
                />
              </label>
            ))}
          </fieldset>
        ))}
        <p className="subtle text-sm">
          Use Save Preferences to apply your choices. These choices do not
          change feedback approval or internal ratings. Sharing applies only to
          feedback with the necessary author and recipient authorization; old
          private comments stay private. AI also requires applicable source and
          author permissions.
        </p>
        <Link
          href="/privacy"
          target="_blank"
          rel="noopener noreferrer"
          className="underline"
        >
          Privacy Policy
        </Link>
        {save.error && (
          <div className="space-y-2">
            <p role="alert">{save.error.message}</p>
            <Button
              variant="outline"
              disabled={save.isPending}
              onClick={() => {
                if (save.variables && !lock.current) {
                  lock.current = true;
                  save.mutate(save.variables);
                }
              }}
            >
              Retry saving preferences
            </Button>
          </div>
        )}
        {confirmPrivate ? (
          <div className="rounded-xl border border-border p-4 space-y-3">
            <p>
              Some saved permissions are enabled. This will turn off all four
              optional settings, including those permissions. Your feedback,
              matches and internal ratings stay saved.
            </p>
            <div className="flex flex-wrap gap-2">
              <Button
                disabled={save.isPending}
                onClick={() => submit(privateChoices)}
              >
                Confirm all four settings off
              </Button>
              <Button
                variant="outline"
                disabled={save.isPending}
                onClick={() => setConfirmPrivate(false)}
              >
                Cancel
              </Button>
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
            <Button disabled={save.isPending} onClick={() => submit(choices)}>
              {save.isPending ? "Saving…" : "Save Preferences"}
            </Button>
            <Button
              variant="outline"
              disabled={save.isPending}
              onClick={() =>
                enabled ? setConfirmPrivate(true) : submit(privateChoices)
              }
            >
              Keep Everything Private
            </Button>
            <Button
              variant="ghost"
              disabled={save.isPending}
              onClick={onDismiss}
            >
              Not Now
            </Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
