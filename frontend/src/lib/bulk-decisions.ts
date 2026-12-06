"use client";
import { useEffect, useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { gql } from "./api";
export const MAX_SELECTED = 100;
export type BulkResult = {id:string;outcome:"SUCCEEDED"|"ALREADY_PROCESSED"|"FAILED";code:string;message:string;status?:string};
export function useLoadedSelection(rows:{id:string;status:string}[],scope:string) {
  const [selection,setSelection]=useState<{scope:string;ids:Set<string>}>({scope,ids:new Set()});
  const eligible=rows.filter(row=>row.status==="PENDING").map(row=>row.id);
  const key=eligible.join(",");
  const selected=selection.scope===scope?eligible.filter(id=>selection.ids.has(id)):[];
  useEffect(()=>{
    const allowed=new Set(key?key.split(","):[]);
    setSelection(old=>({scope,ids:new Set(old.scope===scope?[...old.ids].filter(id=>allowed.has(id)):[])}));
  },[key,scope]);
  return {selected,eligible,
    toggle:(id:string)=>setSelection(old=>{
      const ids=new Set(old.scope===scope?old.ids:[]);
      if(ids.has(id))ids.delete(id);else if(eligible.includes(id)&&ids.size<MAX_SELECTED)ids.add(id);
      return {scope,ids};
    }),
    all:()=>setSelection({scope,ids:new Set(eligible.length<=MAX_SELECTED?eligible:[])}),
    clear:()=>setSelection({scope,ids:new Set()}),
    processed:(results:BulkResult[])=>{
      const done=new Set(results.filter(r=>r.outcome!=="FAILED"||r.code==="NOT_PENDING").map(r=>r.id));
      setSelection(old=>({...old,ids:new Set([...old.ids].filter(id=>!done.has(id)))}));
    },
  };
}
export function useBulkDecisions(kind:"feedback"|"invitation",onResult:(results:BulkResult[])=>void) {
  const client=useQueryClient(),lock=useRef(false);
  const refresh=()=>Promise.all([
    "approvals","pending-feedback-approvals","feedback","submitted-feedback", "personal-match-feedback", "my-match-feedback-conflicts","feedback-details","summary","internal-ratings","skill-radar","performance-summary", "performance-trends", "performance-trends-preview","dashboard","coach-profile","coach-messages","coach-conversations",
    "match-invitations","matches","match","player-matches","analytics","match-history",
  ].map(key=>client.invalidateQueries({queryKey:[key]})));
  const mutation=useMutation({retry:false,
    mutationFn:async({ids,positive}:{ids:string[];positive:boolean})=>{
      const field=kind==="feedback"?(positive?"bulkApproveFeedback":"bulkRejectFeedback"):(positive?"bulkAcceptMatchInvitations":"bulkDeclineMatchInvitations");
      const argument=kind==="feedback"?"feedbackIds":"invitationIds";
      const result=await gql<Record<string,BulkResult[]>>(`mutation BulkDecision($ids:[ID!]!){${field}(${argument}:$ids){id outcome code message status}}`,{ids});
      const rows=result[field],expected=new Set(ids);
      if(!Array.isArray(rows)||rows.length!==expected.size||new Set(rows.map(r=>r.id)).size!==expected.size||rows.some(r=>!expected.has(r.id)||!["SUCCEEDED","ALREADY_PROCESSED","FAILED"].includes(r.outcome)))
        throw Error("Could not confirm every result. Refresh before retrying.");
      return rows;
    },
    onSuccess:async results=>{onResult(results);await refresh();},
    onError:async()=>{await refresh();},
    onSettled:()=>{lock.current=false;},
  });
  return {...mutation,run:(ids:string[],positive:boolean)=>{
    if(lock.current||!ids.length||ids.length>MAX_SELECTED)return;
    lock.current=true;mutation.mutate({ids:[...ids],positive});
  }};
}
