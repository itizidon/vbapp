# Responsive workspace navigation

The workspace header and bottom bar share four primary destinations without creating separate global feedback/match approval links. No backend business rules, Clerk authentication, approval permissions, or database schema were changed.

## Desktop and mobile

Desktop (768px and wider) shows Matches, Feedback, Approvals and Analytics in one non-scrolling row. Account Settings and the training library are in the avatar menu. Notifications and theme remain in the header. Search uses the existing 500ms debounce and five-result picker; below 1280px it opens from a 44px search button, while wider screens retain the inline field. Narrow desktop widths omit decorative nav icons to keep room for labels and utilities.

Below 768px, the header keeps branding, search, notifications and the avatar. The fixed bottom bar is exactly Matches / Feedback / Approvals / More. More exposes Analytics, Account Settings, training and theme. The Account Settings page, including its existing Clerk controls and sign-out action, remains intact. More reflects overflow routes; direct primary links use the current route and nested-route active state.

The bar uses four fixed equal columns, short labels, accessible icons, 44px-or-larger controls and blue active/focus styling. Header/badge sizing reserves space; primary navigation never scrolls horizontally. Header/top and bottom bar use safe-area insets. Main content has 100px plus bottom safe-area padding on phones, so the fixed bar does not cover the final page action. Desktop retains normal bottom spacing.

Avatar, More and compact search use the existing Radix dialog primitive, with accessible titles, focus trapping, Escape/outside dismissal, and focus restoration. Selecting a destination closes its menu; selecting a search result closes search before navigation. The app's existing theme behavior and account logout implementation are preserved.

## Approvals URLs and notifications

`/approvals?tab=feedback` opens Feedback Approvals, preserving Pending / Approved / Rejected, cards, inline selection, selected bulk actions and Load More. `/approvals?tab=matches` opens Match Invitations, preserving invitation statuses and accept/decline controls. Existing bounded Select All on This Page plus Approve Selected remains available; this navigation task does not introduce an unbounded approval of unloaded records.

Tab clicks and arrow/Home/End keyboard navigation update the URL with Next's supported native History API integration. Back/forward updates the active tab without executing mutations or mixing selection. Explicit valid `tab` wins; absent it, a feedback-record link chooses feedback and an invitation-record or legacy `#match-invitations` link chooses matches. Invalid/missing tab values default to feedback.

Feedback notifications link to `?tab=feedback&feedback=ID#approval-ID`; invitation notifications expose `?tab=matches&invitation=ID&invitationStatus=STATUS#invitation-ID`. Existing View Match links and explicit per-invitation actions remain. Notification targets choose Pending feedback or the recorded invitation status; manually changing a status filter clears its old record target so a later notification can reopen it correctly. Opening a link, focusing a card or switching tabs does not approve, accept, reject or mark an item read. Loaded targets scroll/focus; if the target is beyond the loaded page, existing Load More/status controls remain available. Notification dialog focus restoration defers to the target record rather than stealing focus back to the bell. Lists retain their existing authorization and status restrictions.

## Pending badge

The Approvals badge sums only `myPendingApprovalCount` and `myPendingMatchInvitationCount`, never unread counts or completed history. It reuses the existing React Query keys. Navigation observers do not add polling timers: the bell retains its existing count polling and foreground refresh behavior. A complete zero hides the visible badge; values above 99 show 99+.

An unavailable/missing count is not treated as a complete zero. A known partial count shows `N+` with an accessible “At least N…some counts unavailable/counts updating” description. Entirely unavailable counts show an error indicator; loading uses an ellipsis. The bell also avoids asserting a complete total from partial data. Existing bulk/single decision invalidations continue to refresh these same count caches.

## Changed components and tests

- `app-shell.tsx`: stable header layout and content spacing, existing AccountMenu retained.
- `workspace-navigation.tsx`: desktop/mobile destinations, badge, avatar/More menus and responsive search.
- `theme-toggle.tsx`: extracted shared theme control, still exported from AppShell for existing imports.
- `top-player-search.tsx`: optional selection-close callback; debounce/results preserved.
- `approval-navigation.ts`: URL-tab resolution and safe pending-count presentation.
- `approvals-page.tsx`, invitation panel/cards and notification bell: explicit URL tabs and record focus/deep links.
- Existing count hooks: optional non-polling observer mode.
- Shared navigation CSS, component regression tests and an isolated browser harness.

`pnpm --dir frontend test:e2e:navigation` exercises real components/styles with mocked identity and GraphQL on a local Vite harness. It checks 320, 360, 375, 390, 430, 768, 1024, 1440 and 1920px: links and active states, avatar and More, analytics/settings, theme, compact/inline search, deduplicated counts, bottom padding, URL changes/back navigation and notification focus without mutations. The harness is test-only, not a public app route or an authentication bypass. No deployment is performed.


## Verification results

- 255 frontend component/unit tests passed, including navigation/count/error/deep-link regressions.
- 18 navigation browser scenarios passed across all nine requested phone/tablet/desktop widths. They verify menus, theme, compact and inline search, active routes, safe count reuse, Back/forward, record focus, history-to-notification routing, overflow and bottom-bar clearance. No decision mutations were issued by navigation.
- All 12 existing bulk-selection browser regressions passed across six widths in light and dark themes after the routing changes.
- The production frontend build, TypeScript checks and whitespace validation passed. Generated development type references were restored after the isolated build.
- No backend business rule, database migration or authentication policy was changed. No production connection or deployment was performed. No unresolved issue was found in the verified scenarios. Targets beyond loaded pages still use the existing Load More/status controls rather than silently fetching every record.
