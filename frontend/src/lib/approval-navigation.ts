export type ApprovalTab = "feedback" | "matches";
export function approvalTab(params:Pick<URLSearchParams,"get">,hash=""):ApprovalTab {
  const tab=params.get("tab");
  if(tab==="feedback"||tab==="matches")return tab;
  if(params.get("feedback"))return "feedback";
  return params.get("invitation")||hash==="#match-invitations"||hash.startsWith("#invitation-")?"matches":"feedback";
}
export function pendingActionSummary(feedback:number|undefined,invitations:number|undefined,unavailable=false) {
  const valid=(n:number|undefined):n is number=>typeof n==="number"&&Number.isSafeInteger(n)&&n>=0;
  const complete=!unavailable&&valid(feedback)&&valid(invitations);
  const known=(valid(feedback)?feedback:0)+(valid(invitations)?invitations:0);
  return {total:complete?known:undefined,text:complete?(known>99?"99+":known?String(known):""):known?(known>99?"99+":`${known}+`):unavailable?"!":"…",
    label:complete?`${known} pending actions`:known?`At least ${known} pending actions; ${unavailable?"some counts unavailable":"counts updating"}`:unavailable?"Pending counts unavailable":"Pending counts loading"};
}
