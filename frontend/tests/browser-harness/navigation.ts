import {useSyncExternalStore} from "react";
const subscribe=(notify:()=>void)=>{window.addEventListener("popstate",notify);window.addEventListener("hashchange",notify);return()=>{window.removeEventListener("popstate",notify);window.removeEventListener("hashchange",notify);};};
export function navigate(href:string){window.history.pushState(null,"",href);window.dispatchEvent(new PopStateEvent("popstate"));}
export function usePathname(){return useSyncExternalStore(subscribe,()=>window.location.pathname.startsWith("/tests/browser-harness")?new URLSearchParams(window.location.search).get("route")??"/matches":window.location.pathname,()=>"/matches");}
export function useRouter(){return {push:navigate,replace:(href:string)=>{window.history.replaceState(null,"",href);window.dispatchEvent(new PopStateEvent("popstate"));}};}
export function useSearchParams(){const search=useSyncExternalStore(subscribe,()=>window.location.search,()=>"");return new URLSearchParams(search);}
