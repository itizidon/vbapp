"use client";
import Link from "next/link";
import {useMutation} from "@tanstack/react-query";
import {gql} from "@/lib/api";
import { FeedbackPermissionControls } from "./feedback-privacy-controls";
import { EMPTY_DATE_RANGE } from "@/lib/match-date-range";
import { MatchDateFilter } from "./match-date-filter";
import { InfiniteResults } from "./infinite-results";
import { BeachCourtBackground } from "./beach-court-background";
import { FeedbackSummaryStats } from "./feedback-summary-stats";
import { useState } from "react";
import {
  useCatalog,
  useFeedback,
  useFeedbackDetails,
  useUser,
} from "@/lib/hooks";
import { FeedbackCard, CategoryRatingDetails } from "./feedback-card";
import { FeedbackRequestDialog } from "./feedback-request-dialog";
import { PageHeader } from "./page-header";
import { Button } from "./ui/button";
import { LoadingSkeleton, ErrorState, EmptyState, UserAvatar } from "./common";
export function FeedbackList() {
  const catalog = useCatalog();
  const [filter, setFilter] = useState("all");
  const [range, setRange] = useState(EMPTY_DATE_RANGE);
  const feedback = useFeedback(true, filter, range);
  const error =
    catalog.error ?? (feedback.isFetchNextPageError ? null : feedback.error);
  const skills = catalog.data?.sports.flatMap((s) => s.skills) ?? [];
  const rows = (feedback.data?.rows ?? []).filter(
    (f) =>
      filter === "all" ||
      (filter === "match"
        ? !!f.matchId || !!f.matches?.length
        : !f.matchId && !f.matches?.length),
  );
  const filtered = filter !== "all" || !!range.from || !!range.to;
  return (
    <section
      className="matches-history feedback-history"
      aria-label="Feedback history"
    >
      <BeachCourtBackground />
      <div className="matches-history__content">
        <header className="performance-profile__heading matches-history__heading">
          <div>
            <p className="performance-profile__eyebrow">
              BEACH VOLLEYBALL <span>·</span> PLAYER FEEDBACK
            </p>
            <h1>YOUR FEEDBACK</h1>
            <p className="performance-profile__intro">
              See what other players notice. Track your growth.
            </p>
          </div>
          <div className="matches-history__create">
            <FeedbackRequestDialog />
          </div>
        </header>
        <FeedbackSummaryStats />
        <p className="subtle mb-5 text-xs">
          All-time published feedback count · Skill averages use private
          analytics permissions · Filters below apply to the history.
        </p>
        <div className="matches-history__filters feedback-history__filters">
          <div
            role="group"
            aria-label="Feedback filter"
            className="feedback-history__types"
          >
            {[
              { value: "all", label: "All feedback" },
              { value: "match", label: "Match feedback" },
              { value: "general", label: "General feedback" },
            ].map((option) => (
              <Button
                key={option.value}
                variant="outline"
                aria-pressed={filter === option.value}
                onClick={() => setFilter(option.value)}
              >
                {option.label}
              </Button>
            ))}
          </div>
          <MatchDateFilter
            key={`${range.from}:${range.to}`}
            subject="feedback"
            value={range}
            onApply={setRange}
          />
        </div>
        <p className="subtle mb-4 text-xs">
          Newest first · 10 results at a time.
        </p>
        {error ? (
          <ErrorState
            error={error}
            retry={() => {
              void catalog.refetch();
              void feedback.refetch();
            }}
          />
        ) : catalog.isPending || feedback.isPending ? (
          <div
            role="status"
            aria-label="Loading feedback"
            className="feedback-history__grid"
          >
            {[0, 1].map((i) => (
              <div
                key={i}
                className="feedback-history-card feedback-history-card--skeleton"
              >
                <div />
                <div />
                <div />
              </div>
            ))}
          </div>
        ) : rows.length ? (
          <div className="feedback-history__grid">
            {rows.map((f) => (
              <FeedbackCard key={f.id} feedback={f} skills={skills} />
            ))}
          </div>
        ) : (
          <section className="matches-history__empty">
            <EmptyState
              title={
                filtered
                  ? "No feedback matches these filters"
                  : "No feedback here yet"
              }
            >
              {filtered
                ? "Try another feedback type, adjust the dates, or clear the filters."
                : "Request feedback from someone you play with to start your performance journal."}
            </EmptyState>
            {filtered && (
              <Button
                variant="outline"
                onClick={() => {
                  setFilter("all");
                  setRange(EMPTY_DATE_RANGE);
                }}
              >
                Clear all filters
              </Button>
            )}
          </section>
        )}
        <InfiniteResults
          hasNextPage={!!feedback.hasNextPage}
          isFetchingNextPage={feedback.isFetchingNextPage}
          error={feedback.isFetchNextPageError ? feedback.error : null}
          onLoadMore={() => feedback.fetchNextPage()}
        />
      </div>
    </section>
  );
}

export function FeedbackDetails({ id }: { id: string }) {
  const detail = useFeedbackDetails(id);
  const sharing=useMutation({mutationFn:()=>gql(`mutation ApproveGuestSharing($id:ID!){approveGuestCommentSharing(feedbackId:$id){id}}`,{id}),onSuccess:()=>detail.refetch()});
  const catalog = useCatalog();
  const user = useUser();
  if (detail.isPending || catalog.isPending) return <LoadingSkeleton />;
  const error = detail.error ?? catalog.error;
  if (error)
    return (
      <ErrorState
        error={error}
        retry={() => {
          detail.refetch();
          catalog.refetch();
        }}
      />
    );
  const feedback = detail.data!.feedback;
  if (!catalog.data?.sports.some((s) => s.id === feedback.sportId))
    return (
      <EmptyState title="Feedback unavailable">
        Only Beach Volleyball feedback is available here.
      </EmptyState>
    );
  const name = feedback.reviewerId
    ? (feedback.reviewerUsername ?? "Registered player")
    : (feedback.guestName ?? "Guest");
  return (
    <>
      <Link
        href="/feedback"
        className="mb-5 inline-flex min-h-11 items-center text-sm text-primary"
      >
        ← Back to feedback
      </Link>
      <PageHeader
        title="Feedback details"
        description={
          feedback.matchId ? "A perspective from a match." : "General Feedback"
        }
      />
      {feedback.canApproveGuestCommentSharing && <section className="panel space-y-3 mb-4"><p>After reviewing this guest feedback, you can approve its comments and unverified display name for people who have access to the associated match. This does not verify the reviewer or affect internal ratings.</p><Button disabled={sharing.isPending} onClick={()=>sharing.mutate()}>Approve sharing these guest comments</Button>{sharing.error && <p role="alert">{sharing.error.message}</p>}</section>}
      <article className="panel space-y-6">
        <div className="flex items-center gap-3">
          <UserAvatar name={name} />
          <div>
            <h2 className="break-anywhere">{name}</h2>
            <p className="subtle text-xs">
              {new Date(feedback.createdAt).toLocaleString()} ·{" "}
              {feedback.status.toLowerCase()}
            </p>
          </div>
        </div>
        <div>
          <p className="subtle text-xs">Feedback for</p>
          <p className="break-anywhere font-semibold">
            {user.data?.me.id === feedback.recipientId
              ? user.data.me.username
              : `Player ${feedback.recipientId}`}
          </p>
        </div>
        <div>
          {(feedback.matches?.length ?? 0) > 1 ? (
            <div className="space-y-2">
              <h3>Combined feedback · {feedback.matches!.length} matches</h3>
              {feedback.matches!.map((match) => (
                <Link
                  className="block text-primary min-h-11"
                  key={match.id}
                  href={`/matches/${match.id}`}
                >
                  {match.description ||
                    (match.playedAt
                      ? new Date(match.playedAt).toLocaleString()
                      : "View match")}
                </Link>
              ))}
            </div>
          ) : feedback.matchId || feedback.matches?.[0]?.id ? (
            <Link
              className="inline-flex min-h-11 items-center text-primary"
              href={`/matches/${feedback.matchId ?? feedback.matches?.[0]?.id}`}
            >
              View associated match →
            </Link>
          ) : (
            <p className="rounded-lg bg-muted px-3 py-2 text-sm">
              General Feedback
            </p>
          )}
        </div>
        {feedback.overallComment && (
          <p className="break-anywhere whitespace-pre-wrap leading-7">
            {feedback.overallComment}
          </p>
        )}
        <CategoryRatingDetails
          feedback={feedback}
          skills={catalog.data!.sports.flatMap((s) => s.skills)}
        />
        <p className="subtle text-xs">
          Private analytics:{" "}
          {feedback.privateAnalyticsAllowed ? "allowed" : "not allowed"} ·
          Private AI coaching:{" "}
          {feedback.privateCoachingAllowed ? "allowed" : "not allowed"} · Public
          aggregates:{" "}
          {feedback.publicAnalyticsAllowed ? "allowed" : "not allowed"}
        </p>
        {user.data?.me.id === feedback.reviewerId && (
          <FeedbackPermissionControls
            key={feedback.id}
            feedback={feedback}
            showPublic
          />
        )}
      </article>
    </>
  );
}
