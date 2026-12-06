"use client";
import { useEffect, useState } from "react";
import { useUser } from "@/lib/hooks";
import {
  useMatchInvitations,
  type ParticipationStatus,
} from "@/lib/match-invitations";
import {useLoadedSelection,useBulkDecisions} from "@/lib/bulk-decisions";
import {BulkSelectionToolbar} from "./bulk-selection-toolbar";
import { MatchInvitationCard } from "./match-invitation-card";
import { Button } from "./ui/button";
import { Pending } from "./common";
export function MatchInvitationsPanel({active=true,focusedId,requestedStatus}:{active?:boolean;focusedId?:string;requestedStatus?:string}={}) {
  const targetStatus:ParticipationStatus=(["PENDING","ACCEPTED","DECLINED","CANCELED"] as const).find(value=>value===requestedStatus)??"PENDING";
  const user = useUser(),
    [status, setStatus] = useState<ParticipationStatus>(targetStatus),
    query = useMatchInvitations(user.data?.me.id, status);
  const rows = [
    ...new Map(
      (query.data?.pages ?? [])
        .flatMap((p) => p.myMatchInvitations.items)
        .map((row) => [row.id, row]),
    ).values(),
  ];
  useEffect(()=>{if(focusedId)setStatus(targetStatus);},[focusedId,targetStatus]);
  function changeStatus(next:ParticipationStatus){
    if(focusedId){const url=new URL(window.location.href);url.searchParams.delete("invitation");url.searchParams.delete("invitationStatus");if(url.hash.startsWith("#invitation-"))url.hash="";window.history.replaceState(null,"",url.pathname+url.search+url.hash);}
    setStatus(next);
  }
  const loadedIds=rows.map(row=>row.id).join(",");
  useEffect(()=>{if(!active||!focusedId)return;const node=document.getElementById(`invitation-${focusedId}`);node?.focus({preventScroll:true});node?.scrollIntoView?.({block:"nearest"});},[active,focusedId,loadedIds]);
  const selection=useLoadedSelection(rows,`${user.data?.me.id}:${status}`);
  const bulk=useBulkDecisions("invitation",selection.processed);
  return (
    <section
      id="match-invitations"
      className="panel space-y-4"
      aria-label="Match invitations"
    >
      <h2>Match invitations</h2>
      <p className="subtle">
        Accept a match before it appears in your match history. Reading an
        invitation does not accept it.
      </p>
      <label className="field">
        Invitation status
        <select
          disabled={bulk.isPending}
          value={status}
          onChange={(e) => changeStatus(e.target.value as ParticipationStatus)}
        >
          {(["PENDING", "ACCEPTED", "DECLINED", "CANCELED"] as const).map(
            (s) => (
              <option key={s} value={s}>
                {s.charAt(0) + s.slice(1).toLowerCase()}
              </option>
            ),
          )}
        </select>
      </label>
      {status==="PENDING"&&<BulkSelectionToolbar kind="invitation" count={selection.selected.length} eligibleCount={selection.eligible.length} busy={bulk.isPending||query.isFetching} selectAll={selection.all} clear={selection.clear} positive={()=>bulk.run(selection.selected,true)} negative={()=>bulk.run(selection.selected,false)} results={bulk.data} error={bulk.error} labels={Object.fromEntries(rows.map(r=>[r.id,`Match invitation from ${r.inviterUsername}`]))}/>}
      {query.isPending ? (
        <Pending label="Loading match invitations…" />
      ) : query.error ? (
        <div role="alert">
          <p>{query.error.message}</p>
          <Button variant="outline" onClick={() => query.refetch()}>
            Retry invitations
          </Button>
        </div>
      ) : rows.length ? (
        rows.map((item) => <MatchInvitationCard key={item.id} item={item} selected={selection.selected.includes(item.id)} onSelect={status==="PENDING"?selection.toggle:undefined} busy={bulk.isPending}/>)
      ) : (
        <p className="subtle">No {status.toLowerCase()} match invitations.</p>
      )}
      {query.hasNextPage && (
        <Button
          variant="outline"
          disabled={query.isFetchingNextPage||bulk.isPending}
          onClick={() => query.fetchNextPage()}
        >
          {query.isFetchingNextPage ? "Loading…" : "Load more invitations"}
        </Button>
      )}
    </section>
  );
}
