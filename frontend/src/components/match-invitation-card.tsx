"use client";
import Link from "next/link";
import {
  useMatchInvitationAction,
  type MatchInvitation,
} from "@/lib/match-invitations";
import { approvalDate } from "@/lib/approvals";
import { Button } from "./ui/button";
const labels = {
  PENDING: "Pending",
  ACCEPTED: "Accepted",
  DECLINED: "Declined",
  CANCELED: "Canceled",
};
export function MatchInvitationCard({
  item,
  onNavigate, selected=false,onSelect,busy=false,
}: {
  item: MatchInvitation;
  selected?:boolean;onSelect?:(id:string)=>void;busy?:boolean;
  onNavigate?: () => void;
}) {
  const action = useMatchInvitationAction(),
    row = item.status !== "PENDING" ? item : (action.data ?? item);
  return (
    <article
      className={`approval-preview space-y-3 ${selected?"approval-selected":""} ${row.status==="PENDING"&&onSelect?"approval-selectable":""}`}
      aria-label={`Match invitation from ${item.inviterUsername}`}
      id={`invitation-${item.id}`} tabIndex={-1}
    >
      {row.status==="PENDING"&&onSelect&&<label className="approval-inline-select"><input type="checkbox" aria-label={`Select match invitation from ${item.inviterUsername}`} checked={selected} disabled={busy||action.isPending} onChange={()=>onSelect(item.id)}/><span className="sr-only">Select invitation</span></label>}
      <p className="approval-eyebrow">
        Match Invitation · {labels[row.status]}
      </p>
      <h3>{item.inviterUsername} added you to a volleyball match.</h3>
      {item.match.description && (
        <p className="break-anywhere">{item.match.description}</p>
      )}
      <p className="approval-subtle">
        {approvalDate(item.match.playedAt)}
        {item.match.sportName ? ` · ${item.match.sportName}` : ""}
        {item.teamNumber ? ` · Team ${item.teamNumber}` : ""}
      </p>
      {item.match.teams.some((t) => t.score != null) && (
        <p>
          {item.match.teams
            .map((t) => `Team ${t.teamNumber}: ${t.score ?? "—"}`)
            .join(" · ")}
        </p>
      )}
      {row.status === "PENDING" && (
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            disabled={busy||action.isPending}
            onClick={() => action.respond(item.id, "accept")}
          >
            {action.isPending ? "Saving…" : "Accept"}
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={busy||action.isPending}
            onClick={() => action.respond(item.id, "decline")}
          >
            Decline
          </Button>
          {!row.readAt && (
            <Button
              type="button"
              variant="ghost"
              disabled={busy||action.isPending}
              onClick={() => action.respond(item.id, "read")}
            >
              Mark read
            </Button>
          )}
        </div>
      )}
      {action.error && (
        <p role="alert" className="error">
          {action.error.message}
        </p>
      )}
      {action.data && action.data.status !== "PENDING" && (
        <p role="status">
          Invitation {labels[action.data.status].toLowerCase()}.
        </p>
      )}
      {onNavigate&&<Link className="approval-review-link" href={`/approvals?tab=matches&invitation=${encodeURIComponent(item.id)}&invitationStatus=${row.status}#invitation-${encodeURIComponent(item.id)}`} onClick={onNavigate}>Review invitation</Link>}
      <Link
        className="approval-review-link"
        href={
          row.status === "ACCEPTED"
            ? `/matches/${item.matchId}`
            : `/matches/${item.matchId}?invitation=${encodeURIComponent(item.id)}`
        }
        onClick={onNavigate}
      >
        View Match
      </Link>
    </article>
  );
}
