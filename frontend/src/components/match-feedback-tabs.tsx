"use client";
import { useState } from "react";
import Link from "next/link";
import { useInfiniteQuery } from "@tanstack/react-query";
import { gql, FEEDBACK_FIELDS } from "@/lib/api";
import type { Feedback, Skill } from "@/lib/types";
import { CategoryRatingDetails } from "./feedback-card";
import { feedbackReport } from "@/lib/feedback-history";
import { Button } from "./ui/button";
import { Pending } from "./common";
function useMatchFeedbackPage(matchId: string, side: string) {
  return useInfiniteQuery({
    queryKey: ["personal-match-feedback", matchId, side],
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) =>
      gql<{
        myMatchFeedback: {
          items: Feedback[];
          totalCount: number;
          nextCursor: string | null;
        };
      }>(
        `query PersonalMatchFeedback($matchId:ID!,$direction:String!,$cursor:ID){myMatchFeedback(matchId:$matchId,direction:$direction,cursor:$cursor){totalCount nextCursor items{${FEEDBACK_FIELDS}}}}`,
        { matchId, direction: side, cursor: pageParam },
      ),
    getNextPageParam: (page) => page.myMatchFeedback.nextCursor ?? undefined,
  });
}

export function MatchFeedbackTabs({
  matchId,
  skills,
}: {
  matchId: string;
  skills: Skill[];
}) {
  const [direction, setDirection] = useState<"RECEIVED" | "GIVEN">("RECEIVED");
  const received = useMatchFeedbackPage(matchId, "RECEIVED"),
    given = useMatchFeedbackPage(matchId, "GIVEN"),
    query = direction === "RECEIVED" ? received : given;
  const rows = [
    ...new Map(
      query.data?.pages
        .flatMap((p) => p.myMatchFeedback.items)
        .map((row) => [row.id, row]) ?? [],
    ).values(),
  ];
  return (
    <section aria-label="Match feedback" className="space-y-4">
      <h2>Match feedback</h2>
      <div
        role="tablist"
        aria-label="Personal match feedback"
        className="flex gap-2 border-b border-border"
      >
        {(["RECEIVED", "GIVEN"] as const).map((side) => {
          const count = (side === "RECEIVED" ? received : given).data?.pages[0]
            ?.myMatchFeedback.totalCount;
          return (
            <button
              type="button"
              key={side}
              role="tab"
              id={`match-feedback-tab-${side}`}
              aria-controls="personal-match-feedback-panel"
              aria-selected={direction === side}
              tabIndex={direction === side ? 0 : -1}
              className={`min-h-11 rounded-t-xl px-4 ${direction === side ? "bg-accent text-primary" : "subtle"}`}
              onClick={() => setDirection(side)}
              onKeyDown={(event) => {
                if (
                  ["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)
                ) {
                  event.preventDefault();
                  const next =
                    event.key === "Home"
                      ? "RECEIVED"
                      : event.key === "End"
                        ? "GIVEN"
                        : side === "RECEIVED"
                          ? "GIVEN"
                          : "RECEIVED";
                  setDirection(next);
                  document
                    .getElementById(`match-feedback-tab-${next}`)
                    ?.focus();
                }
              }}
            >
              {side === "RECEIVED" ? "Received" : "Given"} ({count ?? "…"})
            </button>
          );
        })}
      </div>
      <div
        role="tabpanel"
        id="personal-match-feedback-panel"
        aria-labelledby={`match-feedback-tab-${direction}`}
        className="space-y-4"
      >
        {query.isPending && <Pending label="Loading match feedback…" />}
        {query.error && (
          <div role="alert">
            <p>{query.error.message}</p>
            <Button variant="outline" onClick={() => query.refetch()}>
              Retry feedback
            </Button>
          </div>
        )}
        {!query.isPending && !query.error && !rows.length && (
          <p className="panel">
            {direction === "RECEIVED"
              ? "No feedback received for this match yet."
              : "You have not given feedback for this match yet. Drafts assigned by another person stay in Approvals until you approve them."}
          </p>
        )}
        {rows.map((f) => {
          const report = feedbackReport(f),
            name =
              direction === "GIVEN"
                ? `For @${f.recipientUsername ?? "Player"}`
                : f.reviewerId
                  ? `From @${f.reviewerUsername ?? "Registered player"}`
                  : `From ${f.guestName || "Guest reviewer"} (unverified guest)`;
          return (
            <details
              key={`${direction}:${f.id}`}
              className="panel min-w-0 space-y-3"
            >
              <summary className="cursor-pointer space-y-2">
                <span className="block font-semibold break-anywhere">
                  {name}
                </span>
                <span className="block text-sm">
                  Overall{" "}
                  {report.average === null
                    ? "Not rated"
                    : `${report.average.toFixed(2)} / 5`}{" "}
                  ·{" "}
                  {f.status === "PUBLISHED"
                    ? "Approved"
                    : f.status.toLowerCase()}
                </span>
                <time className="subtle text-xs" dateTime={f.createdAt}>
                  {new Date(f.createdAt).toLocaleString()}
                </time>
              </summary>
              <CategoryRatingDetails feedback={f} skills={skills} />
              {f.overallComment && (
                <p className="break-anywhere">{f.overallComment}</p>
              )}
              <Link
                className="inline-flex min-h-11 items-center text-primary"
                href={`/feedback/${f.id}`}
              >
                View review
              </Link>
            </details>
          );
        })}
        {query.hasNextPage && (
          <Button
            variant="outline"
            disabled={query.isFetchingNextPage}
            onClick={() => query.fetchNextPage()}
          >
            {query.isFetchingNextPage ? (
              <Pending label="Loading more feedback…" />
            ) : (
              `Load older ${direction === "RECEIVED" ? "received" : "given"} feedback`
            )}
          </Button>
        )}
      </div>
    </section>
  );
}
