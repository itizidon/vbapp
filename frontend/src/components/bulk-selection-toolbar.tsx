"use client";
import { MAX_SELECTED, type BulkResult } from "@/lib/bulk-decisions";
import { Button } from "./ui/button";
export function BulkSelectionToolbar({kind,count,eligibleCount,busy,selectAll,clear,positive,negative,results,error,labels={}}:{
 kind:"feedback"|"invitation";count:number;eligibleCount:number;busy:boolean;selectAll:()=>void;clear:()=>void;positive:()=>void;negative:()=>void;results?:BulkResult[];error?:Error|null;labels?:Record<string,string>;
}) {
 const noun=kind==="feedback"?"feedback review":"match invitation";
 const failures=results?.filter(r=>r.outcome==="FAILED")??[];
 return <section aria-label={`${kind==="feedback"?"Feedback":"Match invitation"} selection`} className="approval-bulk-toolbar">
 <p role="status">{count} {noun}{count===1?"":"s"} selected</p>
 <p className="approval-subtle">Selection covers currently loaded pending items only. Load more keeps visible selections; changing status clears them. Up to {MAX_SELECTED} at a time.</p>
 <div className="flex flex-wrap gap-2">
 <Button variant="outline" disabled={busy||!eligibleCount||eligibleCount>MAX_SELECTED} onClick={selectAll}>Select all on this page</Button>
 <Button variant="outline" disabled={busy||!count} onClick={clear}>Deselect all</Button>
 <Button disabled={busy||!count} onClick={positive}>{kind==="feedback"?"Approve":"Accept"} Selected ({count})</Button>
 <Button variant="outline" disabled={busy||!count} onClick={negative}>{kind==="feedback"?"Reject":"Decline"} Selected ({count})</Button>
 </div>
 {kind==="feedback"&&<p className="approval-subtle">Approve Selected confirms these reviews as yours, including every match in a combined review, and applies the existing rating rules. Selection alone makes no decision and grants no AI or sharing permission.</p>}
 {busy&&<p role="status">Recording decisions…</p>}
 {results&&<div role="status">{results.filter(r=>r.outcome==="SUCCEEDED").length} confirmed · {results.filter(r=>r.outcome==="ALREADY_PROCESSED").length} already handled · {failures.length} failed.</div>}
 {!!failures.length&&<div role="alert"><p>Some decisions could not be completed. Remaining pending items can be retried.</p><ul>{failures.map(r=><li key={r.id}>{labels[r.id]??`Selected ${noun}`}: {r.message}</li>)}</ul></div>}
 {error&&<p role="alert">{error.message} The list has been refreshed; check each item before retrying.</p>}
 </section>;
}
