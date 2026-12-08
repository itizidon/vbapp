# Browser-local guest name suggestions

Match creation, adding guests while editing a match, and guest feedback forms share `GuestNameAutocomplete`. Suggestions appear on focus, match substrings without case sensitivity, and allow manual entry. Arrow keys move through suggestions, Enter selects, and Escape closes the list. Selecting a name never submits the form. The dropdown includes individual removal and Clear all saved names; Clear name only clears the current input.

Names are remembered **after the server accepts the action**, not when typing or adding a player to an unsaved match draft. Match creation uses returned persisted guest participants; editing saves the name after the add-guest mutation succeeds. Feedback saves the submitted guest name after a successful single or multi-match submission. Failed submissions and registered reviewer submissions do not add guest names.

## Storage

- `bvbtips:recentGuestNames:v1:account:<encoded Clerk user ID>`: JSON array for that signed-in account, shared by its guest-name inputs.
- `bvbtips:lastGuestReviewerName:v1:account:<encoded Clerk user ID>`: that account's last submitted guest reviewer name, as a string.
- `bvbtips:recentGuestNames:v1` and `bvbtips:lastGuestReviewerName:v1`: separate anonymous guest reviewer history and last reviewer name.

Only non-empty names of at most 100 characters are stored. Names are trimmed, deduplicated case-insensitively, limited to 20, and ordered with newly used names first. Reuse preserves the latest spelling. No old unscoped list is imported into an account. Storage failures or malformed entries do not prevent submitting forms. Other tabs and mounted inputs refresh suggestions on storage changes.

The Clerk session supplies the namespace. Account changes remount the provider and forms, so another account does not inherit suggestions or drafts. Persistence is disabled until the session is established, and when Clerk is not configured. Anonymous history is separate from registered-account history, including when the signed-in account hands the device to a guest reviewer.

The last reviewer is offered only when focusing the input; it is never automatically filled. This is a preference on a potentially shared device, not verified identity, proof of consent, or a permission. Existing approval, identity, guest disclosure and privacy rules still apply. Names persist on this browser until removed or browser site data is cleared; they are never synced to Clerk metadata or a new backend record. Clearing suggestions leaves existing matches and feedback unchanged.

## Verification

From `frontend`:

```sh
pnpm test
pnpm typecheck
pnpm test:e2e:guest-names
```

The focused unit/component tests are `guest-names.test.tsx`, `guest-match-names.test.tsx`, and `guest-feedback-categories.test.tsx`. They cover storage/recency/limits, SSR, unavailable storage, keyboard/touch input, management, isolation, guest-to-registered switching, and successful versus failed submissions. Browser tests use the actual component and shared CSS at 320px, 768px and 1440px, with light/dark rendering, touch selection, keyboard navigation and overflow checks. Their Vite harness is test-only, not an application route or authentication bypass.
