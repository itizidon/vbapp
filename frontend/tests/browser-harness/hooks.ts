export function useUser(){return {data:{me:{id:"user_browser_fixture",username:"Browser fixture"}},isPending:false};}

export function useCatalog(){return {data:{sports:[{id:"sport-browser",name:"Beach Volleyball",slug:"beach-volleyball",skills:["attack","defense","passing","setting","serving"].map(slug=>({id:slug,name:slug,slug,active:true}))}]},isPending:false,refetch:async()=>{}};}
