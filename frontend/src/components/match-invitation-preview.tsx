"use client";
import Link from "next/link";
import { useMatchInvitation } from "@/lib/match-invitations";
import { MatchInvitationCard } from "./match-invitation-card";
import { LoadingSkeleton, ErrorState } from "./common";
export function MatchInvitationPreview({
  id,
  matchId,
}: {
  id: string;
  matchId: string;
}) {
  const query = useMatchInvitation(id);
  if (query.isPending) return <LoadingSkeleton />;
  if (query.error)
    return <ErrorState error={query.error} retry={() => query.refetch()} />;
  if (query.data?.matchInvitation.matchId !== matchId)
    return <p role="alert">This invitation belongs to a different match.</p>;
  return (
    <section className="mx-auto max-w-xl space-y-5">
      <h1>Match invitation</h1>
      <p className="subtle">
        Review the match details before confirming your participation.
      </p>
      <MatchInvitationCard item={query.data.matchInvitation} />
      <Link className="underline" href="/matches">
        Back to My Matches
      </Link>
    </section>
  );
}
