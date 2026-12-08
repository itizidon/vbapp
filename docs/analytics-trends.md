# Analytics: Overview, Trends and AI Coach

## Existing architecture and changes

The existing Analytics page combined `PerformanceProfile` (career summary and the internal/self-assessment radar), `AiCoach`, and a single-category Recharts line chart. `DashboardService` supplied the legacy `myAnalytics` daily aggregates and `myCategoryFeedback` observations. `Feedback.matchId` represents a single match; `FeedbackMatch` associates one combined source with several matches. General feedback has neither association. The official rating algorithm and AI eligibility are separate services and SQL policies.

The redesign reuses DashboardService, Recharts, the existing AnalyticsChart component, time/skill helpers, radar, rating history and AI Coach. The legacy GraphQL operations retain their existing semantics. There is no new user model, migration, permission write, background job or external provider call in the chart path.

## Frontend and routing

`/analytics` defaults to Overview. Internal tabs update `?tab=overview`, `?tab=trends` or `?tab=coach` through Next navigation without scrolling or a document reload. Direct links, refresh and history navigation read the same query parameter. They are not global navigation entries. The route has a Suspense boundary for useSearchParams.

- **Overview** retains the official internal/self-assessment radar and career summary. A compact preview adds received-feedback counts, average rating and recent observation days for the past month, plus the career win/loss record and View Detailed Trends. Selecting a skill in the existing profile opens Trends for that skill.
- **Trends** contains the complete chart workspace, its controls and accessible data table. The initial configuration is Skill Ratings, 1M, All Received, all five backend categories, Daily Average and comparison off. No saved chart preferences existed; none are written to Clerk. Categories retain their IDs/descriptions from the backend. Their existing radar hues use theme-appropriate contrast on the chart.
- **AI Coach** hosts the original component and conversation interface. Once visited it stays mounted across tab changes, preserving its draft and selected conversation. The new chart filters are never passed into its context, prompts or retrieval.

Metric and time range stay above a collapsible Filters & display section. Filters open on desktop and start collapsed on mobile. Feedback-only controls disappear for Win Rate. Category controls remain available while requests load; private statistics/charts do not display a previous source's results under a new filter label. Query keys include all settings, and obsolete fetches can be aborted. The chart and its stable inputs are memoized. Existing feedback, approval and match actions invalidate the new chart caches.

The old overlapping Chart Mode dropdown and individual-feedback switch were removed. Existing official internal and self-assessment time histories remain in a separate, lazily loaded section using RatingHistoryChart.

## GraphQL API

Authenticated operation:

```graphql
query PerformanceTrends($filters: PerformanceTrendInput!) {
  myPerformanceTrends(filters: $filters) {
    categories { id name slug description }
    points { date skillId dataset average count }
    summaries { dataset average reviewCount observationCount }
    reviews { feedbackId skillId submittedAt rating status matchIds }
    nextCursor
    wins { date wins losses ties scoredMatches rateWins rateLosses winRate }
    from before timeZone feedbackSource
  }
}
```

The filters argument itself is optional. The private backend also defaults to All Received, Skill Ratings, 1M and Daily Average. Supported filters:

| Field | Values |
| --- | --- |
| metric | SKILL_RATINGS, WIN_RATE |
| period | 1W, 1M, 3M, YTD, 1Y, ALL |
| feedbackSource | ALL_RECEIVED, APPROVED_ONLY, CUSTOM |
| feedbackStatuses | PUBLISHED, PENDING, REJECTED; used for Custom |
| skillCategories | Up to five distinct, active volleyball skill IDs; omitted means all five |
| aggregation | DAILY_AVERAGE, INDIVIDUAL, ROLLING_AVERAGE |
| rollingDays | 7 or 30 |
| compareApprovedVsAll | Boolean; choose at most two skills for comparison |
| timeZone | Valid IANA timezone; UTC if omitted |
| from, before | Optional explicit bounds; end is clamped to now |
| cursor, limit | Individual observation page; default 100, maximum 200 |

The actor always comes from Clerk authentication; there is no recipient override. A foreign or filter-mismatched cursor is rejected. Reuse returned `from` and `before` for subsequent pages. Observation cursors retain full database timestamp precision and are scoped to actor, time bounds, timezone, source/statuses, skills, display and comparison. The frontend carries those bounds automatically.

## Eligibility and status filtering

All Received is an exploratory **private numerical** dataset. It does not mean all rows or all drafts. A review must satisfy all of these:

1. Its recipient is the authenticated actor and its sport/skill are active Beach Volleyball categories.
2. Its status is Published, Pending or Rejected. Deleted and Hidden rows are excluded.
3. Existing recipient visibility applies: **assigned reviews remain private until the registered reviewer approves them**. An assigned Pending or Rejected draft cannot be exposed by this chart. Authorized Pending/Rejected records without that approval requirement can be included.
4. Existing numerical permission remains valid: registered/historical records need the stored numerical grant and notice version; current direct guest records may use their existing PRIVATE_ANALYTICS disclosure purpose. Numerical consent withdrawal is respected. Shared-device/delegated guest records do not gain new consent merely by being charted.
5. No existing moderation job denies/restricts use of its ratings.

Approved Only selects Published reviews within that same scope. Custom selects only the requested supported statuses; an empty selection returns no observations. General and guest reviews are not rejected because they lack a match or a Clerk reviewer. Guest AI authorization is not required for numerical charting, but this feature does not retroactively grant missing numerical permission.

This preserves the existing production privacy boundary. In particular, a small user base does not make an unapproved assigned draft visible to its recipient. Broadening that visibility would require a separate, explicitly reviewed approval/disclosure policy change. The UI explains this limitation.

## Aggregation, comparison and charts

All reads use a repeatable-read transaction. PostgreSQL aggregates observations directly from FeedbackRating joined to its single Feedback source; match associations are not joined into aggregates. One combined review linked to three matches therefore contributes one observation per skill, not three. Multiple general reviews remain separate observations with their actual submission dates. Legacy sources without a submittedAt use createdAt. UTC-stored submission timestamps are converted explicitly before grouping in the requested local timezone.

Daily averages are observation-weighted and include sample counts. Summary averages and counts reflect the chosen source, skills and exact period, with distinct feedback IDs for review counts. Seven/30-calendar-day rolling curves use sums and observation counts, including up to 30 days of warmup history; summary counts cover only the selected period. Missing days are absent/null rather than zero ratings.

Comparison displays All Received and Approved Only with separate names, solid/dashed lines and circle/diamond point markers. The UI requires an explicit reduction to one or two skills, explains the limit, and never silently removes categories. It also shows both summary averages and sample counts.

Individual Reviews uses scatter points with no connecting line. Pages are explicit, with loaded/total observation counts and a Load more action. The accessible table includes status, general/match scope and an authorized View review link. Aggregate ALL-range data is not capped; individual pages are bounded without hiding total counts.

## Win rate

Win results use confirmed participation, completed past matches and fully recorded two-team scores. Cancelled, in-progress, unconfirmed and incomplete matches are excluded. Ties retain the existing exclusion from the win-rate denominator and are reported separately. Daily and 7/30-day rolling rates use actual wins/losses. `rateWins` and `rateLosses` identify the numerator/denominator inputs for the displayed rate, while wins/losses/ties/scoredMatches describe the day. Tooltip and table expose these values. Missing dates break the line instead of fabricating 0% losses.

Feedback approval/source controls never enter the match-result query. Charts use 0–5 ratings or 0–100% win rates, clear legends, theme-aware tooltips and expandable keyboard-accessible tables. Empty states offer All time or All Received as applicable.

## Integrity, performance and rollout

Official ratings, approval transitions, match results, analytics privacy preferences, source comments and rating history are never changed by a chart query. Pending and rejected observations in this view do not create internal contributions, events, extraction jobs or embeddings. AI Coach and public profile operations continue to use their existing stricter policies. All Received is private and is not a public-player analytics endpoint.

The queries use the existing recipient, feedback-rating and match-participant indexes. There are a constant number of SQL queries per request, no author-name lookups and no raw match-history download. No schema migration or new environment variable is required. Deploy the matching backend before the frontend that calls the new operation; no production deployment was performed as part of this work.

Rolling averages are implemented. Optional period-over-period significance/change statistics are not presented: the cards instead show actual averages, distinct review counts and observation counts, avoiding unsupported claims on small samples. Chart settings are local component state; the URL preserves the selected tab, not every filter across reloads.

## Main files

- `frontend/src/components/analytics-page.tsx`: internal routing, Overview and Trends workspace.
- `frontend/src/components/analytics-chart.tsx`: existing chart renderer extended for multiple skills, scatter, comparisons and missing values.
- `frontend/src/lib/performance-trends.ts`: shared frontend settings, response contracts and gap helper.
- `frontend/src/app/(workspace)/analytics/page.tsx`: Suspense boundary.
- `src/analytics/dashboard.service.ts` and `dashboard.resolver.ts`: new authenticated operation on the existing service.
- `src/analytics/trends.models.ts`, `trends.ts`, `trends.query.ts`: input/output contracts, validation/eligibility and SQL aggregation.
- Existing mutation cache invalidation helpers, api.ts, theme CSS, test harness and tests.

## Validation

The new tests cover backend defaults, local month/year/DST boundaries, all supported statuses, visibility restrictions, consent withdrawal, ordinary guest ratings without AI consent, moderation, general/combined sources, weighted rolling curves, individual paging, authentication and unchanged source/rating/job snapshots. Frontend tests cover defaults, source/custom controls, categories/comparison, point pagination, win-rate controls, lazy official history, URL navigation and preservation of the coach draft. A delayed-response test verifies that an older All Received response cannot overwrite Approved Only results.

The browser harness renders the actual components with test-only API/Clerk transport. It checks 320, 360, 375, 390, 430, 768, 1024 and 1440px widths, tab links, refresh, Back/Forward, the existing coach draft, scatter rendering, win-rate controls and no page overflow. It is not a production route or authentication bypass.

```sh
cd frontend
npm run test:e2e:analytics
```

Actual final check counts are recorded in the implementation report. Paid/live provider processing was not run. All PostgreSQL writes used to create test fixtures were confined to isolated local test databases.

### Final results (December 6, 2026)

| Check | Result |
| --- | --- |
| Backend unit suite | 345 passed |
| Frontend unit/component suite | 271 passed |
| Focused PostgreSQL regressions | 88 distinct integration tests passed across two runs (new trends, decimal ratings, guest privacy, match identity, AI Coach and account privacy) |
| Browser cases | 16 scenarios passed across all eight widths; four navigation cases were rerun successfully using DOM readiness after load waits timed out during concurrent builds |
| TypeScript | Backend and frontend passed |
| Production builds | NestJS and Next.js passed |
| Prisma validation / diff whitespace | Passed |

The targeted database commands also reran the ten new settings/validation unit tests, already included in the 345-unit total. Optional paid/live OpenAI tests were not run. No remaining build/type/test failure is outstanding. The eligibility and preference limitations described above are intentional; no new permissions or schema migration were introduced.

## Strict GraphQL validation regression fix (December 7, 2026)

Recent Performance and Trends use the same frontend `PerformanceTrends` operation and the `filters: PerformanceTrendInput` argument. The query, argument name and SDL already matched. The failure was in Nest's request validation: this input had GraphQL Field decorators but no class-validator metadata, while main.ts enabled transform, whitelist and forbidNonWhitelisted. Consequently every supported field was rejected as non-whitelisted. The earlier GraphQL test app had omitted the global production pipe and missed the failure.

The fix adds optional/type/value/bound validators to every filter, per-item array validation and explicit Date transformation. Shared allowed-value lists keep the DTO and service consistent. Existing GraphQL String field contracts remain unchanged; no enum or unrelated operation was renamed. A shared createValidationPipe factory now supplies exactly the same strict configuration to the real bootstrap and regression tests. Unknown properties still fail. Unset/null optional DTO properties no longer overwrite the service's All Received/default chart settings, and nullable/omitted filters remain supported.

Changed implementation files: `src/analytics/trends.models.ts`, `trends.constants.ts`, `trends.ts`, `dashboard.resolver.ts`, `src/common/validation.ts` and `src/main.ts`. Regression tests are in `test/performance-trend-validation.spec.ts` and `test/integration/performance-trends.integration.spec.ts`.

Verification:

- Reproduced all thirteen original whitelist errors before the fix.
- 382 backend unit tests passed, including 37 new strict-validation cases.
- 11 PostgreSQL/GraphQL integration tests passed with production validation installed. The HTTP regression sends the exact frontend query and checks Overview, all Trends filters/modes, pagination, omitted/null inputs, invalid values, unknown fields, authentication and recipient isolation.
- 271 frontend tests passed. NestJS and Next.js production builds and backend typechecking passed; Next also ran frontend typechecking.
- The code-first GraphQL schema was regenerated and is byte-for-byte unchanged; there is no separate operation-codegen script in this repository. Prisma Client was also regenerated without applying migrations.
- A read-only connection to localhost/sports verified Overview and all Trends modes against existing local feedback. The tested recipient had two eligible reviews with ten rating observations; Win Rate returned 42 recorded days. The database contained 84 feedback sources. Before/after source, association and internal-rating checksums matched.
- The stopped local server process was restored in Nest watch mode and the live localhost:3000 GraphQL endpoint returned HTTP 200 with all thirteen filter fields.

No database reset, feedback/status update, rating recalculation, privacy relaxation, production change or deployment was performed. Current permission rules can legitimately produce an empty custom-status result; that is distinct from the fixed validation failure. Refresh an already-open Analytics page to replace its cached error with a new request.
