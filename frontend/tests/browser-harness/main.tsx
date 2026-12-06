// Browser-only component harness. It is not a Next.js route and cannot bypass app authentication.
import React from "react";
import {createRoot} from "react-dom/client";
import {QueryClient,QueryClientProvider} from "@tanstack/react-query";
import {AnalyticsPage} from "../../src/components/analytics-page";
import {AppShell} from "../../src/components/app-shell";
import {usePathname} from "./navigation";
import {ThemeProvider} from "next-themes";
import {MatchFeedbackTabs} from "../../src/components/match-feedback-tabs";
import {ApprovalsPage} from "../../src/components/approvals-page";
import "../../src/app/globals.css";
const navigationHarness=new URLSearchParams(window.location.search).get("harness")==="navigation";
function NavigationPreview(){const path=usePathname();return <ThemeProvider attribute="class" defaultTheme="light" enableSystem={false}><AppShell>{path==="/approvals"?<ApprovalsPage/>:<><h1>{path==="/analytics"?"Analytics":path==="/account"?"Account Settings":path==="/feedback"?"Feedback":"Matches"}</h1><p>Existing page content</p><div style={{minHeight:1000}}/><button id="last-page-action" style={{minHeight:44}}>Last page action</button></>}</AppShell></ThemeProvider>;}
createRoot(document.getElementById("root")!).render(<QueryClientProvider client={new QueryClient({defaultOptions:{queries:{retry:false},mutations:{retry:false}}})}>{(new URLSearchParams(window.location.search).get("harness")==="analytics"||new URLSearchParams(window.location.search).get("preview")==="analytics")?<ThemeProvider attribute="class" defaultTheme="light" enableSystem={false}><main style={{maxWidth:1200,margin:"0 auto",padding:8}}><AnalyticsPage/></main></ThemeProvider>:new URLSearchParams(window.location.search).get("harness")==="match-feedback"?<main style={{maxWidth:1000,margin:"0 auto",padding:8}}><MatchFeedbackTabs matchId="match-browser" skills={[{id:"passing",sportId:"sport",name:"Passing",slug:"passing",active:true,requiredForSelfAssessment:false}]}/></main>:navigationHarness?<NavigationPreview/>:<main style={{maxWidth:1000,margin:"0 auto",padding:8}}><ApprovalsPage/></main>}</QueryClientProvider>);
