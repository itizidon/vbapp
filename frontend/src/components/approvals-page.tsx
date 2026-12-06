"use client";
import { MatchInvitationsPanel } from "./match-invitations-panel";
import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import {approvalTab,type ApprovalTab} from "@/lib/approval-navigation";
import { useUser } from "@/lib/hooks";
import { useApprovals, type ApprovalStatus } from "@/lib/approvals";
import { FeedbackApprovalCard } from "./feedback-approval-card";
import { BeachCourtBackground } from "./beach-court-background";
import {useLoadedSelection,useBulkDecisions} from "@/lib/bulk-decisions";
import {BulkSelectionToolbar} from "./bulk-selection-toolbar";
import { Button } from "./ui/button";
import { Pending } from "./common";
export function ApprovalsPage() {
  const params = useSearchParams();
  const query = params.toString();
  const [tab, setTab] = useState<ApprovalTab>(()=>approvalTab(params));
  useEffect(() => {
    const sync = () => setTab(approvalTab(new URLSearchParams(window.location.search),window.location.hash));
    sync();
    window.addEventListener("hashchange", sync);
    window.addEventListener("popstate", sync);
    return () => {window.removeEventListener("hashchange", sync);window.removeEventListener("popstate",sync);};
  }, [query]);
  function changeTab(next:ApprovalTab) {
    const url=new URL(window.location.href);
    url.searchParams.set("tab",next);
    if(next==="matches"){url.searchParams.delete("feedback");if(url.hash.startsWith("#approval-"))url.hash="";}
    else {url.searchParams.delete("invitation");url.searchParams.delete("invitationStatus");if(url.hash.startsWith("#invitation-")||url.hash==="#match-invitations")url.hash="";}
    if(url.href!==window.location.href)window.history.pushState(null,"",url.pathname+url.search+url.hash);
    setTab(next);
  }
  return (
    <section className="approvals-page" aria-label="Approvals and invitations">
      <BeachCourtBackground />
      <div className="approvals-page__content">
        <header className="approvals-heading">
          <p className="approval-eyebrow">BEACH VOLLEYBALL · YOUR REVIEWS</p>
          <h1>Approvals and invitations</h1>
          <p>Review assigned feedback or respond to invitations. Selecting an item does not confirm it.</p>
        </header>
        <div role="tablist" aria-label="Approval type" className="approval-tabs">
          {(["feedback", "matches"] as const).map((value, index) => (
            <button key={value} type="button" role="tab"
              id={`approval-type-${value}`} aria-controls={`approval-type-panel-${value}`}
              aria-selected={tab === value} tabIndex={tab === value ? 0 : -1}
              onClick={() => changeTab(value)}
              onKeyDown={event => {
                if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
                event.preventDefault();
                const next = event.key === "Home" ? "feedback" : event.key === "End" ? "matches" : index === 0 ? "matches" : "feedback";
                changeTab(next);
                document.getElementById(`approval-type-${next}`)?.focus();
              }}>
              {value === "feedback" ? "Feedback Approvals" : "Match Invitations"}
            </button>
          ))}
        </div>
        <div role="tabpanel" id="approval-type-panel-feedback" aria-labelledby="approval-type-feedback" hidden={tab !== "feedback"}>
          <FeedbackApprovalsPanel active={tab==="feedback"} />
        </div>
        <div role="tabpanel" id="approval-type-panel-matches" aria-labelledby="approval-type-matches" hidden={tab !== "matches"}>
          <MatchInvitationsPanel active={tab==="matches"} focusedId={params.get("invitation")??undefined} requestedStatus={params.get("invitationStatus")??undefined} />
        </div>
      </div>
    </section>
  );
}
function FeedbackApprovalsPanel({active}:{active:boolean}) {
  const user = useUser(),
    [status, setStatus] = useState<ApprovalStatus>("PENDING"),
    selected = useSearchParams().get("feedback");
  const [notice, setNotice] = useState("");
  useEffect(()=>{if(selected)setStatus("PENDING");},[selected]);
  function changeStatus(next:ApprovalStatus){
    if(selected){const url=new URL(window.location.href);url.searchParams.delete("feedback");if(url.hash.startsWith("#approval-"))url.hash="";window.history.replaceState(null,"",url.pathname+url.search+url.hash);}
    setStatus(next);
  }

  const query = useApprovals(user.data?.me.id, status);
  const rows = [
      ...new Map(
        (query.data?.pages ?? [])
          .flatMap((p) => p.myFeedbackApprovals.items)
          .map((r) => [r.id, r]),
      ).values(),
    ],
    count = query.data?.pages[0]?.myFeedbackApprovals.totalCount;
  const loadedIds=rows.map(row=>row.id).join(",");
  useEffect(()=>{
    if(!active||!selected)return;
    const node=document.getElementById(`approval-${selected}`);
    node?.focus({preventScroll:true});node?.scrollIntoView?.({block:"nearest"});
  },[active,selected,loadedIds]);
  const selection=useLoadedSelection(rows,`${user.data?.me.id}:${status}`);
  const bulk=useBulkDecisions("feedback",selection.processed);
  return (
    <section aria-label="Feedback approvals">
      <div>
        <h2>Feedback approvals</h2>
        <div
          className="approval-tabs"
          role="tablist"
          aria-label="Approval status"
        >
          {(
            [
              ["PENDING", "Pending"],
              ["PUBLISHED", "Approved"],
              ["REJECTED", "Rejected"],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              role="tab"
              disabled={bulk.isPending}
              id={`approval-tab-${value}`}
              aria-controls="approval-panel"
              aria-selected={status === value}
              tabIndex={status === value ? 0 : -1}
              onKeyDown={(event) => {
                if(bulk.isPending)return;
                const values: ApprovalStatus[] = [
                  "PENDING",
                  "PUBLISHED",
                  "REJECTED",
                ];
                const current = values.indexOf(value);
                const next =
                  event.key === "ArrowRight"
                    ? values[(current + 1) % 3]
                    : event.key === "ArrowLeft"
                      ? values[(current + 2) % 3]
                      : event.key === "Home"
                        ? values[0]
                        : event.key === "End"
                          ? values[2]
                          : null;
                if (next) {
                  event.preventDefault();
                  changeStatus(next);
                  document.getElementById(`approval-tab-${next}`)?.focus();
                }
              }}
              onClick={() => changeStatus(value)}
            >
              {label}
            </button>
          ))}
        </div>
        {notice && (
          <p role="status" className="approval-subtle">
            {notice}
          </p>
        )}
        <div
          id="approval-panel"
          role="tabpanel"
          aria-labelledby={`approval-tab-${status}`}
          className="approval-panel"
          aria-busy={query.isPending}
        >
          {typeof count === "number" && (
            <p className="approval-subtle" role="status">
              {count}{" "}
              {status === "PENDING"
                ? "pending"
                : status === "PUBLISHED"
                  ? "approved"
                  : "rejected"}{" "}
              {count === 1 ? "review" : "reviews"} · Newest first
            </p>
          )}
          {query.isPending ? (
            <Pending label="Loading approvals…" />
          ) : query.error && !query.data ? (
            <div className="approval-empty" role="alert">
              <h2>Couldn’t load approvals.</h2>
              <p>{query.error.message}</p>
              <Button variant="outline" onClick={() => void query.refetch()}>
                Retry
              </Button>
            </div>
          ) : null}
          {query.data && !rows.length && !query.isPending && (
            <div className="approval-empty">
              <h2>
                {status === "PENDING"
                  ? "You’re all caught up!"
                  : `No ${status === "PUBLISHED" ? "approved" : "rejected"} feedback yet`}
              </h2>
              <p>
                {status === "PENDING"
                  ? "No feedback is waiting for your approval."
                  : "Your completed decisions will appear here."}
              </p>
            </div>
          )}
          {selected &&
            status === "PENDING" &&
            query.data &&
            !query.hasNextPage &&
            !rows.some((r) => r.id === selected) && (
              <p className="approval-subtle">
                That item may already have been handled. Check Approved or
                Rejected for your completed decisions.
              </p>
            )}
          {status==="PENDING"&&<BulkSelectionToolbar kind="feedback" count={selection.selected.length} eligibleCount={selection.eligible.length} busy={bulk.isPending||query.isFetching} selectAll={selection.all} clear={selection.clear} positive={()=>bulk.run(selection.selected,true)} negative={()=>bulk.run(selection.selected,false)} results={bulk.data} error={bulk.error} labels={Object.fromEntries(rows.map(r=>[r.id,`Feedback for @${r.recipientUsername}`]))}/>}
          <div className="approval-card-list">
            {rows.map((row) => (
              <FeedbackApprovalCard
                key={`${row.id}:${row.id === selected ? "requested" : "normal"}`}
                feedback={row}
                selected={selection.selected.includes(row.id)} onSelect={status==="PENDING"?selection.toggle:undefined} busy={bulk.isPending}
                initialOpen={row.id === selected}
                onNotice={setNotice}
              />
            ))}
          </div>
          {query.error && query.data && (
            <div role="alert">
              <p>Couldn’t refresh approvals. {query.error.message}</p>
              <Button
                variant="outline"
                onClick={() =>
                  query.isFetchNextPageError
                    ? void query.fetchNextPage()
                    : void query.refetch()
                }
              >
                Retry
              </Button>
            </div>
          )}
          {query.hasNextPage && (
            <Button
              className="approval-load-more"
              variant="outline"
              disabled={query.isFetchingNextPage||bulk.isPending}
              onClick={() => void query.fetchNextPage()}
            >
              {query.isFetchingNextPage ? (
                <Pending label="Loading more approvals…" />
              ) : (
                "Load more approvals"
              )}
            </Button>
          )}
        </div>
      </div>
    </section>
  );
}
