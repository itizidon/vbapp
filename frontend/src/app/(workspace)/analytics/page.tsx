import {Suspense} from "react";
import { AnalyticsPage } from "@/components/analytics-page";
export default function Page(){return <Suspense fallback={<p role="status">Loading analytics…</p>}><AnalyticsPage/></Suspense>;}
