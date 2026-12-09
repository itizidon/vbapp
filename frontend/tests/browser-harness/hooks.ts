export function useUser(enabled = true){return {data:enabled && new URLSearchParams(location.search).get("session") !== "guest" ? {me:{id:"user_browser_fixture",username:"Browser fixture"}} : undefined,isPending:false};}

export function useMatches(){return {data:{pages:[]},isPending:false,hasNextPage:false,isFetchingNextPage:false};}
export function useMatch(){return {data:undefined,isPending:false};}

export function useCatalog(){return {data:{sports:[{id:"sport-browser",name:"Beach Volleyball",slug:"beach-volleyball",skills:["attack","defense","passing","setting","serving"].map(slug=>({id:slug,name:slug,slug,active:true}))}]},isPending:false,refetch:async()=>{}};}
