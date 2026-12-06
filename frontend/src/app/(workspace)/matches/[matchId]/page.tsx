import { MatchInvitationPreview } from "@/components/match-invitation-preview";
import { notFound } from "next/navigation";
import { z } from "zod";
import { MatchDetails } from "@/components/match-pages";
export default async function Page({
  params, searchParams,
}: {
  params: Promise<{ matchId: string }>;
  searchParams: Promise<{ invitation?: string }>;
}) {
  const { matchId } = await params;
  if (!z.uuid().safeParse(matchId).success) notFound();
  const { invitation } = await searchParams;
  if (invitation) {
    if (!z.uuid().safeParse(invitation).success) notFound();
    return <MatchInvitationPreview id={invitation} matchId={matchId}/>;
  }
  return <MatchDetails id={matchId} />;
}
