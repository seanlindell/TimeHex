# TimeHex iOS App — Roadmap

Status: active (2026-07-06). Covers the iOS client; Android is noted where a decision now affects it later.

**Tracking:** all phases below are filed as GitHub issues [#62–#96](https://github.com/seanlindell/TimeHex/issues) under milestones "iOS M1" through "iOS M7", plus two backlog epics (offline sync, watchOS).

## Approach

**Recommendation: native SwiftUI**, targeting iOS 17+.

- The stated goals — native feel, offline tracking, mobile-exclusive features — are exactly where native is strongest. A time tracker's killer iOS features (Live Activities in the Dynamic Island for the running flow, WidgetKit widgets, Siri/App Intents, a watchOS companion) are all first-party frameworks that work best from Swift.
- The backend needs no rewrite: it is already a clean REST API with API-key auth (`authorizeRequest` accepts an `Authorization` header on every endpoint), so the iOS app is purely a new client.
- Alternatives considered: **React Native/Expo or Flutter** would give both platforms from one codebase and are the right call if shipping Android fast matters more than platform polish. **Kotlin Multiplatform** (shared sync/data layer, native SwiftUI + Compose UIs) is worth revisiting when Android starts *if* the offline sync engine has grown complex — the sync engine is the one component that hurts to write twice. For now, plain SwiftUI keeps iOS simple.

## Repo structure

**Recommendation: monorepo.** Put the app in `ios/` (later `android/`) inside the TimeHex repo.

- The API contract (endpoint shapes, `shared/types/view`, `shared/types/service`) lives here; a monorepo lets one PR change an endpoint and its mobile consumption together, and gives tooling/agents full-stack visibility.
- Solo-maintainer project: no team-boundary reason to split repos.
- Mechanics: Xcode project in `ios/` works fine (Xcode Cloud and GitHub Actions both support subdirectory projects); use path filters in CI so web CI doesn't run on iOS-only changes and vice versa; add `ios/` DerivedData etc. to `.gitignore`.

---

## Phase 0 — Decisions & setup

- [x] Apple Developer Program enrollment; bundle ID (e.g. `com.timehex.app`), App Store name check. (#62)
- [ ] Minimum iOS version (recommend iOS 17: modern SwiftUI, Observation framework, SwiftData available for the later offline phase).
- [x] Create `ios/` Xcode project (SwiftUI lifecycle), SwiftLint/SwiftFormat config, and a GitHub Actions macOS job (build + unit tests) with path filtering. (#63, #64)
- [ ] Decide dependency posture (recommend near-zero: URLSession, Keychain Services, Swift Charts are all first-party).

## Phase 1 — Backend prep for mobile clients

The web app authenticates with session cookies; a native client should not. Work needed on the Nuxt side before the app can sign in:

- [x] **Token login endpoint** — e.g. `POST /api/auth/token`: verify email/password, mint a long-lived device token (reuse the API-key machinery in `ApiKeyService`, full-permission, labeled per device), return it for Keychain storage. Include a revoke endpoint / list devices in settings. (#65)
- [ ] **Sign in with Apple** — App Store guideline 4.8: an app offering Google sign-in **must** also offer Sign in with Apple. Backend: verify Apple identity tokens, link/create accounts alongside the existing Google OAuth path in `UserService`.
- [x] **Bot mitigation direction** — decided and implemented in #87: **rate limiting + a verification email are the security boundary for every client; Turnstile stays on the web forms only, as an advisory filter.** See the decision note below.
- [x] **Account deletion endpoint** — App Store guideline 5.1.1(v) requires in-app account deletion for apps with account creation/login. This doesn't exist yet (only API-key deletion). Needs `UserService` support + endpoint; benefits the web app too. (#67)
- [x] **Manual entry creation endpoint** — `POST /api/entry/create`. Wanted independently of the mobile app: today entries can only be produced by stopping/splitting flows or editing existing ones. Respect the entry-split setting, refresh day records, document it. (#68)
- [x] **API audit for client completeness** — confirm every roadmap read/write has an endpoint, note response shapes (PascalCase vs legacy) for the Swift models, check error-semantics consistency. Document anything added with `defineRouteMeta` (see CLAUDE.md). (#69 — findings below)

### API audit — gap analysis (2026-07-14, #69)

Every read/write named in Phases 2–6 was mapped to an endpoint. Results:

**Gaps found and fixed in #69:**

- **Session-only endpoints a device-token client couldn't reach** (they used `requireUserSession()` directly, so an `Authorization` header got a 401). Switched to `authorizeRequest()`: `GET user/settings` (entry-split + percentage-calc settings, needed in Phase 2), `GET user/apikeys` + `POST user/deleteApiKey` (sign-out must revoke the device token — the app has its key `Id` from `auth/token`'s `NewApiKeyView`), and `POST user/deleteAccount` + `POST email/startAccountDeletion` (guideline 5.1.1(v) requires deletion *in-app*; password/email-code confirmation still applies).
- **No bucket restore.** `bucket/alldeleted` listed soft-deleted buckets but nothing could undelete one (web included). Added `POST /api/bucket/restore` and `POST /api/bucket/permanentdelete` (with `GET /api/bucket/deleteimpact/[id]` for the pre-delete warning) through the repository/service layers, with tests and API docs, plus a "Deleted Buckets" restore/purge section on the web app's `/buckets` page.

**Known gaps deliberately left open:**

- **Sign in with Apple** — tracked separately (#66); required before App Store review since Google sign-in is offered.
- **In-app signup, email verification, bot mitigation** — `auth/signup` required Turnstile and the `email/*` verification flows are session-based; deferred to Phase 6 (#87, #88) per the login-only-early-builds decision. *Resolved for the backend half in #87: `auth/signup` now takes a native `deviceName` path with no CAPTCHA and mints a device token — see the bot mitigation decision above.*
- **`POST user/newApiKey` stays session-only** on purpose: a leaked device token shouldn't be able to mint new keys. Devices are created only via `auth/token` (credentials required).

**Response shapes (input for the Swift models work, #71):** everything returns PascalCase view/service models **except** these legacy shapes — `record/[day]` + `record/days` (`dayRecordType`), `composite/day` (`dataTimeEntryType` pipeline), `composite/goals` (`dataGoalStatusType`), `composite/percentage` (`{ percentage: number }`), and `watch/percentages` (camelCase `{ date, day, percentage }[]`). `composite/goalcompletionseries` is already PascalCase (`GoalCompletionPointView`). All POSTs return the `ActionResult` envelope (`Success`/`Message`/`ResponseObject`).

**Error semantics (verified consistent, no changes needed):** missing/invalid credentials → HTTP 401 (an invalid API key falls through to the session check, so native clients still see 401); read-only key on any POST → HTTP 403 (thrown centrally in `authorizeRequest`); *(#117)* a suspended account → HTTP 403 on **every** request, both auth paths (including the three session-only routes, `user/newApiKey`, `auth/applelink` and `auth/googlelink`, which gate themselves, and the Apple link callback, which rechecks because its token outlives the initial gate), with `data.code = "account_suspended"` distinguishing it from the read-only 403 (which now carries `data.code = "read_only_key"`) — deliberately not a 401, because signing out and back in would succeed and then fail again; domain failures → HTTP 200 with `ActionResult.Success=false` (`Message` is developer-facing; `goaloverride/*` and `deleteAccount` carry user-facing copy in `ResponseObject`). Two client-side notes: GET endpoints return `null`/`[]` with HTTP 200 for invalid params rather than 400 (Swift models should decode optionals), and rate limits (`auth/token`, `email/startAccountDeletion`) return `Success=false` with a "Rate limit exceeded" message rather than HTTP 429.

### Bot mitigation decision (2026-07-31, #87)

**Decision: per-IP/per-email rate limiting plus a verification email sent at signup are the defense, applied uniformly to web and native. Cloudflare Turnstile is kept on the three web forms only and is explicitly *not* a security boundary.**

What drove it:

- **The public API reframes the threat.** TimeHex deliberately offers a documented REST API with user-issued keys, so device attestation on `auth/token` would buy almost nothing — anyone who wants to script the API can just get a key. The only genuinely unauthenticated abuse surfaces are **signup** (bulk account creation) and the **email-sending** endpoints (inbox spam on someone else's address, billed to our Resend account). Both are shaped exactly like rate-limiting problems.
- **App Attest was assessed and rejected as disproportionate.** It would need an `app_attest_keys` table, CBOR + X.509 chain verification against Apple's root (a small community npm package or ~400 lines of hand-rolled crypto), a nonce endpoint and per-request assertions with counter/replay handling — and `DCAppAttestService.isSupported` is **false in the Simulator**, so the whole Phase 6 signup flow would become device-only to test, behind a dev bypass flag that must never ship enabled. It is also Apple-only, so Android would repeat all of it with Play Integrity. Revisit only if signup abuse actually materializes.
- **Turnstile is honestly labelled.** `auth/signup` skips the CAPTCHA when the request carries a `deviceName` (the native path), so an attacker can bypass the widget by sending that field. It is retained because most real-world signup spam is naive form-fill that never reads the API, but the rate limit is what actually bounds account creation. Removing Turnstile entirely was the alternative considered and is still a reasonable future cleanup.

What changed on the server:

- **`auth/signup` is now usable by native clients.** With `deviceName` present it skips Turnstile and returns a device token (`NewApiKeyView`) instead of opening a session, matching `auth/apple`. Without it, the web path is unchanged. It also now sends the verification email itself (best effort — a mail failure is logged, never fails the signup) and returns a clean `Email already in use` result instead of a 500 from the unique constraint.
- **New limits** in `RateLimitService`: `signupIp` (5/hr — the real ceiling on bulk signup), `loginIp` (20/hr) + `loginEmail` (10/hr), and `completeResetPasswordIp` (10/hr). `auth/login` had **no CAPTCHA and no rate limit at all** before this; that was the largest gap found.
- **Email verification stays optional** (it still only gates password reset). Hard-gating unverified accounts was considered and rejected as a behavior change for existing web users; purging stale unverified accounts is deferred to #116.

Two things that can only be checked in production, because dev can't exercise them: `@nuxtjs/turnstile` injects Cloudflare's always-pass test secret (`1x0000…AA`) whenever `nuxt.options.dev` is true, so **`verifyTurnstileToken` succeeds for any token, including an empty one, on a dev server** — the web-path rejection is unverifiable locally. And `RESEND_API_KEY` is unset in dev, so `sendVerificationEmail` throws from the `Resend` constructor; that is what exercised the best-effort catch during verification, but a real send has never run through the signup path.

## Phase 2 — iOS foundation

- [x] **API client**: thin URLSession wrapper; base URL config (dev vs prod); `Authorization` header injection; typed errors (401 → sign-out flow, `403` read-only key message). (#70)
- [x] **Models**: Swift `Codable` structs mirroring the view/service models. Note the API returns **PascalCase** members (`Id`, `TimeBucketId`, …) and some legacy reporting endpoints (`record/*`, `composite/*`, `watch/percentages`) return older camel/snake shapes — model each endpoint from `apidocumentation.vue` (or `/openapi.json`), don't assume one convention. Decode `ActionResult<T>` (`Success`/`Message`/`ResponseObject`) as the envelope for all POSTs. (#71)
- [x] **Auth/session layer**: Keychain storage for the device token; sign-in screen; sign-out (revoke + clear); launch-time auth state. (#72)
- [x] **Design system**: colors/typography matching TimeHex branding but with native components (no attempt to clone the web UI); dark mode from day one. (#73)
- [x] **Timezone semantics**: respect the per-user timezone setting (`user/timezone`) for day boundaries, and surface the mismatch prompt behavior the web has (`TimezoneMismatchPrompt`) when device TZ ≠ account TZ. (#74)

### Phase 2 notes (2026-07-27, #70–#74)

Conventions the client layer settled on, and the API quirks that forced them:

- **`Authorization` takes the raw key**, with no `Bearer` prefix — `authorizeRequest` SHA-256s the header value as-is. Verified against a dev server: both a missing header and an invalid key return **401** (an invalid key falls through to the session check), so `.unauthorized` is the only credential failure the client needs to model.
- **Timestamps are not uniform.** Everything time-tracking related is epoch *seconds*; `ApiKeyView.CreatedAt` is epoch *milliseconds* (`Date.now()`). Some seconds values are also computed with Luxon's `toSeconds()` and can arrive **fractional** (e.g. `CurrentFlowView.Duration`), so Swift models decode all wire timestamps as `Double` and `Epoch` centralizes the conversions. This note originally blamed `entry/today` for appending a synthetic entry for the running flow with a fractional `EndTime` — that was never true of `entry/today`; it was `entry/summary`, and that behavior has since been removed. **Entry lists now contain real entries only**, so every `Id` in them is an entry id and their timestamps are whole-second entry columns.
- **Retries are GET-only.** Every mutating endpoint is non-idempotent, so retrying `flow/new` or `entry/create` could duplicate a record.
- **Rate limits are domain failures**, not HTTP 429 (`auth/token`, `auth/apple`, `email/startAccountDeletion`, and as of #87 also `auth/signup` and `auth/login`), so the client sniffs `ActionResult.Message` rather than the status code. Every one of them is the string `Rate limit exceeded (<action>)`.
- **Bucket/tag/goal colors are free-form CSS strings.** The web writes the color picker's output straight into `color:`, and its "Random Color" button (`Math.random().toString(16)`) drops leading zeros, so roughly 1 in 16 generated colors is an invalid 5-digit hex. `Color(hex:)` accepts the four valid CSS hex forms and returns nil otherwise, falling back to a theme color the way a browser falls back to the inherited one.
- **No custom brand palette exists** — the web runs Nuxt UI on its stock `primary: green` / `neutral: slate`, so the iOS theme mirrors those Tailwind scales rather than inventing colors.
- **`http://localhost:3000` needs no ATS exception** (verified with a live round-trip from the simulator), so debug builds point at `pnpm dev` out of the box.
- **Sign in with Apple** posts the *raw* nonce while handing Apple its SHA-256 hex — `AppleAuthService` re-hashes to compare. The button still needs the **Sign in with Apple capability enabled** on the target before it will work at runtime.
- The app target sets `SWIFT_DEFAULT_ACTOR_ISOLATION = MainActor`, so the networking, model, and timezone-math types are explicitly `nonisolated`; only the stores and views are main-actor bound.

## Phase 3 — Core tracking MVP

The smallest app worth using daily: see what's running, start/stop/switch, review today.

- [x] **Current flow screen** (home): live elapsed timer; start a flow in a bucket (`flow/new`), stop (`flow/stop`), switch bucket (`flow/replace`), split (`flow/split`); add/clear tags on the running flow. (#75)
- [x] **Bucket picker**: `bucket/all`, colors, favorites/recents ordering for fast starts. (#76)
- [x] **Today view**: `entry/today` list, edit an entry (times, bucket, tags), delete, split. (#77)
- [x] **Manual entry creation**: add-entry form (bucket, start/end, tags) against the new `entry/create` endpoint. (#78)
- [x] **Tags**: list and assign existing tags (tag CRUD arrives in Phase 6). (#79)
- [x] **Pull-to-refresh + basic resilience**: retry on transient failures, offline *detection* with a clear "you're offline" state (true offline queuing is Phase 8). (#80)

### Phase 3 notes (2026-07-28, #75–#80)

Everything lives under `ios/TimeHex/Tracking/`, with one `TrackingStore` behind the Track tab: the running flow, today's entries, buckets, and tags move together, so splitting them per screen would only add cache-invalidation work.

- **No entry endpoint includes the running flow** (as of #112). It used to be appended to `entry/summary`, with the *flow's* id in a list where every other `Id` is an entry id — so a tap-to-edit on that row addressed an unrelated record. Today's list is therefore safe to edit row-by-row, and the flow is rendered from `flow/current` as its own non-editable card. The web does the same, via `CurrentFlow` in `MainHeader`.
- **Three different "change the running flow" operations**, kept as three controls because they are not interchangeable server-side. **Switch** (`flow/new`) banks the elapsed time as an entry and restarts in the new bucket; **Adjust** (`flow/replace`) rewrites the flow in place and banks nothing; **Split** (`flow/split`) banks up to a chosen moment and carries on. The web draws the same distinction as its "New Timer" / "Adjust Timer" tabs.
- **Setting a tag selection needs all three tag endpoints.** `flow/add-tag` can only add; `flow/clear-tags` can only remove everything; `flow/replace` can set an arbitrary non-empty set but rewrites the flow's bucket and description on the way through, so the current values have to be sent back with it. `TrackingStore.setFlowTags` picks by delta: empty → clear, pure additions → add-tag per tag, anything with a removal → replace. Note also that `flow/replace` treats an empty `newTags` as "leave them alone", so adjusting a flow down to no tags takes an extra `clear-tags` call.
- **`entry/edit` replaces tags rather than merging them**, and `description` is `input.description ?? entry.description` — so an empty string is the only way to clear a description, and an omitted `newTags` is a silent "remove every tag". The client always sends both.
- **`entry/split` used to ignore the per-half bucket and description fields** when the entry already had a bucket, which is why the iOS split sheet offers only a split point and lets both halves inherit the original. #110 fixed the precedence, so per-half pickers are now possible — a small follow-up for whoever wants them.
- **The elapsed timer is a `TimelineView(.periodic(from: startDate, by: 1))`** that recomputes `now - startTime` every tick rather than incrementing a counter. SwiftUI stops refreshing it in the background and the first frame after returning is already correct, so background/foreground needs no scene-phase handling for the *timer* — the scene-phase hook exists only to re-read what the flow is, in case it changed on the web.
- **Recents are device-local** (`BucketRecents`, `UserDefaults`), seeded from today's entries on a device that has never started a flow, and cleared at sign-out so the next account doesn't inherit the previous one's bucket ids. There is no recents endpoint, and ordering from `entry/today` alone would leave the picker unordered every morning.
- **Offline (#80) is detection, not queuing.** `NetworkMonitor` (`NWPathMonitor`) drives a banner and a resync-on-reconnect trigger; a failed load keeps the last good data on screen read-only instead of collapsing to an empty list, and writes are refused outright rather than dropped. **Idempotence audit:** unchanged from Phase 2 — retries stay GET-only, because every write M3 added (`flow/new`, `flow/split`, `entry/create`, `entry/split`) creates a record, and `flow/stop` would bank a second entry. The reconnect trigger is a counter, not the `isOnline` boolean, so two disconnections in a row both fire.

## Phase 4 — Goals & reporting

- [x] **Goal progress**: `goal/progress` — today's goal completion as the second tab; ring visuals, with the day's headline percentage from `composite/percentage`.
- [x] **Day view**: `composite/day` + `entry/summary` — per-day breakdown, Swift Charts doughnut, reachable from History and from Track.
- [x] **History**: calendar month with day-percentage coloring (`record/days`), plus the hourly heatmap (`entry/heatmap`).
- [x] Goal/goal-override *editing* arrives in Phase 6; M4 only reads. (Shipped in #91 — the day screen's goal cards are now the way into a past day's override.)

**Phase 4 notes (what a reviewer should know):**

- **`GoalAddedUpdated` was added to `goal/progress`** (`GoalProgressView`, `GoalService.getProgress`). The web's asterisk convention (#61) covers both an active override *and* a goal added or updated that day, but the public goal endpoint only carried the override half, so it couldn't be reproduced client-side. `composite/day` and `record/days` already had the flag.
- **Two endpoints feed the Goals tab, on purpose.** `goal/progress` folds the running flow into each goal's total; `composite/percentage` (the number the web dashboard shows) does not. The client can't compute the overall percentage itself — the formula weights each goal and the view model carries no weight — so the per-goal rings run slightly ahead of the headline figure while a flow is running, and catch up when it stops. Same lag the web has.
- **`record/days` returns no dates.** It is one element per day from `startDate` to `endDate` inclusive, positional; `HistoryStore` zips it back onto the days it asked for, which also absorbs a short response instead of shifting every day by one.
- **The completion gradient is ported stop-for-stop** from `app/utils/getGradientColor.ts` (`CompletionGradient`), including its `Math.round`, because "month colors match the web calendar" is the acceptance criterion. It's used as a cell *fill* rather than text colour — at phone size that's the only version that reads as a heat map — with the percentage printed inside so colour isn't carrying the meaning alone.
- **Day-detail stores are `@State`-owned by the screen.** A `navigationDestination` closure re-runs on every redraw of the presenting view, so a store constructed there and passed in is a fresh, empty store each time; `.id(dayKey)` is what gives a different day a different store.
- **`GoalStatusValue` gained `.fail`**, which only a *finished* day produces — while the day is still running, an unmet goal stays `incomplete`.

## Phase 5 — Native platform features (the payoff)

- [x] **Live Activity**: running flow in the Dynamic Island / Lock Screen — elapsed time, bucket color, stop button. This alone justifies going native. (#84)
- [x] **WidgetKit widgets**: goal completion today, current flow, quick-start buttons (interactive widgets, iOS 17). (#85)
- [x] **App Intents / Siri / Shortcuts**: "Start a Deep Work flow", "Stop my flow" — also unlocks Action Button and automation triggers (e.g. start a flow on arriving at a location, via user-made Shortcuts, before any first-party geofencing). (#86)
- [ ] **watchOS companion** (stretch): `watch/percentages` already exists server-side — start/stop from the wrist + complication.

### Phase 5 notes (2026-07-30, #84–#86)

M5 is the first milestone with **more than one process running TimeHex code**: the app, the widget extension, and whichever process an App Intent is dispatched to. Most of what follows is a consequence of that.

- **`ios/TimeHexShared/` is compiled into both targets** (the app and `TimeHexWidgets`), rather than being a framework. The models, `APIClient`, the keychain store, the design tokens, the Live Activity attributes and the widget-facing intents all moved there; nothing in them changed. A shared framework would have been the other option and is worth revisiting if a watch app lands, but for two targets it is pure overhead.
- **The device token moved into a shared keychain access group** (`$(AppIdentifierPrefix)net.timehex.app`) so the widget can authenticate as the same device. `KeychainDeviceTokenStore.load()` copies a pre-M5 item into the group the first time it sees one, so upgrading doesn't sign anyone out, and `clear()` deletes both. It *copies* rather than moves because the Simulator ignores access groups — both queries address the same item there, and a delete would take the new copy with it.
- **Cached data lives in the App Group** (`group.net.timehex.app`), as one `TrackingSnapshot`. The widget always tries the network first and falls back to the snapshot, marked "may be out of date", so a reload in a tunnel shows the last reading rather than an empty box. `BucketRecents` moved to the same container so the widget's quick-start buttons and the in-app picker agree on order; a device upgrading starts with an empty list and re-seeds from today's entries.
- **A flow stopped on the web is handled by reconcile-on-read, a background poll, and a stale date** (poll and refresh action added 2026-09-27). Written before the server could push; since #205 a server with an APNs key does (see *The server pushes timer changes* below), and these three remain for the servers without one and for a push that doesn't arrive:
  - every read of the flow (launch, foreground, pull-to-refresh, any mutation, any intent) calls `FlowActivityController.sync(with:)`, which updates or ends the activity to match the server;
  - while an activity is showing, `FlowRefreshTask` keeps one `BGAppRefreshTask` pending (`net.timehex.app.flow-refresh`, five-minute floor) that re-reads `flow/current` and syncs. Cancelled the moment no activity shows, since the widgets reload on their own timeline;
  - each sync pushes the content's `staleDate` an hour out. Past it, the island and Lock Screen say the reading may be out of date, and that notice — plus a refresh button beside Stop — runs `RefreshFlowIntent`.
  **What iOS allows, and what it doesn't:** `earliestBeginDate` is a floor, not a schedule — the system picks the real cadence from usage, battery and thermal state (a few times an hour for an app in regular use), and runs nothing at all after the user force-quits the app, in Low Power Mode, or with Background App Refresh off. A background run may *update or end* an activity but never *start* one (`Activity.request` throws `ActivityAuthorizationError.visibility`); only the foreground app or a `LiveActivityIntent` — Shortcuts, Siri, a widget or activity button — may. So a flow started on the web reaches the island on the next app open or "Refresh Flow", not on the next poll. The handler is registered from a `UIApplicationDelegate` rather than SwiftUI's `.backgroundTask` modifier, which registers too late on a background launch (a widget button, a Siri phrase) and aborts the launch on iOS 18.4. The Simulator refuses every `BGTaskScheduler.submit` with `.unavailable` (Background App Refresh reads as available there all the same), so the poll's arming, re-arming and cancelling were verified from the system log and the run itself needs a device; the Refresh button, the intent and the activity end were verified end to end in the Simulator. **Push-to-update is the real fix**, and followed in #205.
- **Tracking outlives its activity** (2026-09-29). iOS ends every Live Activity eight hours after it was *requested*, and that clock is the activity's, not the flow's: a switch of bucket updates the activity in place, so a day of back-to-back flows is one activity, and it ends in the middle of a flow whose own timer may read twenty minutes. The island drops an ended activity at once, but the card stays on the Lock Screen for up to four more hours in `ActivityState.ended` — still listed in `Activity.activities`, still counting (the timer is system-drawn), and deaf to every update. `sync(with:)` used to update the first activity in that list whatever its state, so the card sat unchanged, with the app open or closed, until someone swiped it away. Two rules now cover it:
  - **renewal** — an activity records when it was requested (`FlowActivityAttributes.requestedAt`; ActivityKit exposes no such date), and once it is four hours old the next sync that may start an activity replaces it, so the clock starts again long before it runs out;
  - **replacement** — an activity that has ended all the same is replaced rather than updated.
  Deciding and starting happen under one lock, and of several showing activities the youngest is the one kept: syncs arrive from the app, from intents and from the background poll on different threads, and three that overlapped on one old activity each started its replacement.
  Both rules need the right to start an activity, which a background run doesn't have (`ActivityAuthorizationError.visibility`). There an old activity is updated in place as before, and an ended card stays while it still describes the flow — its Stop and refresh buttons are `LiveActivityIntent`s, which may do the replacing — and is dismissed once it doesn't. So the limit can still be reached by someone who tracks for eight hours without opening the app or touching a TimeHex button; the card then recovers on the next one. Verified in the Simulator: an activity ended under the default dismissal policy (the same state as the system's own end) is replaced, a five-hour-old one is renewed in the foreground and updated in place from the background, three overlapping syncs leave one activity, and `liveactivitiesd` logs the end it schedules at request + 8 h. Checked there and found sound: an update after a force quit and relaunch, an update from the background, and an update to a stale activity (which also clears the notice). The system's own eight-hour end needs a device and the eight hours.
- **The server pushes timer changes to the Live Activity** (#205, 2026-12-28). `PushService` sends an update or an end to the activity's own token, and a push-to-start (iOS 17.2 and later) where a timer starts and no activity is showing. `FlowPushRegistrar` registers both kinds of token under the device's API key, so signing out drops them. What was learned on the way:
  - ActivityKit decodes a payload with Swift's default date strategy, seconds since 2001, not the epoch seconds the rest of the API uses, and drops one it can't decode without a word;
  - a push-to-start must carry an `alert`. It wakes the app in the background just long enough to register the new activity's token, after which the app reads the flow once, in case it changed in between;
  - the device that made a change isn't pushed to, or the server would start a second activity beside the one the app is starting;
  - the stale date is four hours on an activity the server pushes to, and the background poll asks for a run every thirty minutes rather than five;
  - only the team that signs an app can push to it, so a self-hosted server can't push to the published app;
  - verified in the Simulator: it issues real tokens of both kinds, the app registers and takes them back, and the server's requests for a start, a switch and a stop went to a stand-in for APNs. `simctl push` refuses Live Activity payloads, so **delivery to a phone still needs a device and a key**.
- **Nothing ticks on a timeline.** The elapsed time everywhere — widget, Lock Screen, Dynamic Island — is `Text(timerInterval:)`, which the system advances itself. A running flow therefore costs *zero* widget reloads and zero Live Activity updates per second; the reload intervals in `WidgetRefreshPolicy` (15 min running / 30 min idle / 1 h signed out) exist only to catch changes made on the web, since the app reloads timelines directly after anything it does itself.
- **Two start intents, on purpose.** `StartFlowIntent` takes a `BucketEntity` and is what Siri and the Shortcuts editor use. Widget buttons get `QuickStartFlowIntent`, which carries a bucket id and name as primitives — an `AppEntity` parameter has to be resolved through the system registry before the intent runs, and a button in the widget process never gets that far (the tap did nothing, with `Prepared bucket to BucketEntity(nil)` in the log). `QuickStartFlowIntent` is `isDiscoverable = false` so Shortcuts doesn't list two "Start Flow" actions.
- **Every flow intent is a `LiveActivityIntent`**, which makes them run in the *app's* process even when tapped in a widget with the app closed. Only an app may start a Live Activity, so an intent running in the extension could stop a flow but would leave the island showing it forever. This is also why the island's Stop and refresh buttons work: same intents, app process, one run that both talks to the server and updates the activity. The read-only `CurrentFlowIntent` conforms too, so "What am I tracking" from a shortcut reconciles the island as a side effect, and `RefreshFlowIntent` ("Refresh Flow", "Sync TimeHex") exists for automations and for the activity's own buttons.
- **`updateAppShortcutParameters()` is required, not an optimization.** A phrase with a parameter in it ("start a *deep work* flow") is only offered once the system has been handed a snapshot of that parameter's values; without the call, "Start Flow" was missing from the Shortcuts app entirely while the two parameterless actions showed up fine. `TrackingStore` calls it whenever it loads the bucket list.
- **Simulator limits on verification.** Live Activities (including the island's Stop button), both widgets, and the widgets' quick-start and stop buttons were all verified end to end against a dev server. **Running an intent from an App Shortcut tile or a Siri phrase, and resolving a `BucketEntity` parameter, cannot be verified in the Simulator**: `linkd` can't derive a bundle identity for an ad-hoc-signed simulator build (`Not a platform binary, checking teamId... Unable to get teamId from net.timehex.app`), and without one no `AppEntity` is registered and App Shortcut dispatch fails for *any* intent, parameters or not. What is verifiable there does work — all three actions appear under TimeHex in Shortcuts, "Start a `Bucket` flow" renders its summary, and the bucket picker populates from `BucketEntityQuery` with the account's real buckets. The remaining step needs a device build.
- **Device-build prerequisites** (none of which affect the Simulator): the App ID needs the App Groups and Keychain Sharing capabilities, the `group.net.timehex.app` group has to exist, and `net.timehex.app.widgets` has to be registered. Xcode's automatic signing handles all three on the first device run.

## Phase 6 — In-app signup & management

Everything a user needs so the website is never required — must be complete before launch.

- [x] **Bot mitigation** (backend): rate limiting + verification email as the uniform boundary, Turnstile web-only; `auth/signup` gained a CAPTCHA-free native path that mints a device token. (#87 — decision recorded under Phase 1)
- [x] **In-app signup**: email/password with email verification, Sign in with Apple as a signup path, honors `SIGNUPS_ENABLED`. The backend is ready — `POST auth/signup` with `deviceName` returns a `NewApiKeyView` exactly like `auth/token`, and sends the verification email itself. (#88)
- [x] **Bucket management**: create/edit, soft-delete/restore. (#89)
- [x] **Tag management**: create/edit/delete. (#90)
- [x] **Goal & goal-override management**: goals with ranges/periods, overrides — the most complex management surface. (#91)

### Phase 6 notes (2026-08-02, #88–#91)

Signup now stays native from first launch through the first flow. The sign-in
screen checks the public `GET auth/signup` capability before offering account
creation (the POST remains authoritative), and the form validates name, email,
password length, and confirmation locally before consuming the signup rate
limit. A successful email/password signup stores the returned device token
immediately and moves to an in-app verification step; Sign in with Apple uses
the same existing token exchange and enters the app directly because Apple has
already verified the address.

Verification emails keep their existing `https://timehex.net/verifyemail`
links. The app claims that path as a Universal Link, while the Nuxt server
publishes the Apple association document from
`/.well-known/apple-app-site-association`. The screen also accepts a pasted link
or raw token and can call `email/startVerification` to resend, which makes the
flow testable against localhost where Universal Links cannot work. Email
verification remains optional, matching the server decision in #87; the user
can continue and verify later without losing the device token.

Production/device follow-up: enable Associated Domains for the
`net.timehex.app` App ID (alongside the existing Sign in with Apple capability),
deploy the association route, and verify one real signup email on a signed
device build. Apple's association CDN and real Resend delivery cannot be tested
on the Simulator.

Everything lives under `ios/TimeHex/Management/`, one store per kind
(`BucketManagementStore`, `TagManagementStore`, `GoalManagementStore`) sharing
`CatalogMutating` for the write path. No backend change was needed: every
endpoint these screens use already existed and is already documented.

- **Cached lists needed an invalidation signal.** `AppShell` owns the tracking
  and goal-progress stores so a tab switch doesn't refetch, which means a bucket
  renamed in Settings would have kept its old name on the Track tab all session.
  One shared `CatalogRevision` counter, bumped by every successful write and
  watched on the `TabView`, was enough — the writers don't need to know who is
  listening. The day-detail screen watches it too, because an override changes
  that day's percentage.
- **Editing a goal changes its id.** `goal/edit` ends the current period and
  writes a *new* `time_goals` row so past days keep reporting against the bounds
  that were in force then. So the editor pops and the list refetches rather than
  patching in place, and a stale id is a routine outcome, not an error — the
  form says the goal "may have been changed on another device" instead of
  showing a failure.
- **That is also why a past override is reached from the day screen.** An
  override outlives the goal version it was made for, and there is no
  "list overrides" endpoint — `composite/day` is the only thing that reports an
  existing override's id. Tapping a goal ring on the day screen opens it;
  `GoalManagementStore.goalName` falls back to `goal/[id]` for the versions
  `goal/all` no longer lists. The Goals tab covers today (long-press a ring),
  and the goal form itself offers a fresh override for any date.
- **`goaloverride/*` is the one family whose failures are user-facing**, and it
  puts them in `ResponseObject` while `Message` stays developer-facing —
  `ActionResult.userFacingOutcome` is the one place that inverts the usual
  preference.
- **Deleted buckets stay selectable in the goal form.** A goal can legitimately
  still count time from a soft-deleted bucket, and hiding them would silently
  drop them from the goal on the next save (the endpoints rewrite the whole
  bucket set every time).
- **Delete impacts are fetched with the list, not from the dialog.** A permanent
  bucket delete has to say how many entries go with it, so `bucket/deleteimpact`
  runs for every deleted bucket up front and the Delete Forever button stays
  disabled until its count lands — the same rule the web's list follows.
- **Colours are written as `#rrggbb` and never as the web's random value.**
  `Color.hexString` clamps and formats six digits (a `ColorPicker` works in
  extended sRGB and can hand back out-of-range components), and
  `randomBucketHex` generates in HSB with saturation and brightness pinned, so
  the app cannot produce the invalid five-digit hex the web's "Random Color"
  button emits roughly one time in sixteen.
- **The 3–4 capital-character code rule is client-side on both clients** — the
  column accepts anything. It is matched here (`CodeRules`) so a code created in
  the app is one the web's form can save, which does mean a legacy two-letter
  code has to be lengthened before that bucket can be edited on either client.
- **Duration bounds are hours/minutes/seconds wheels, not just h/m.** The web's
  input has second granularity, and rounding a stored bound on open would be a
  silent edit of the user's goal.

## Phase 7 — TestFlight & App Store launch

- [ ] Privacy policy page + App Privacy questionnaire (data collected: email, usage data).
- [ ] App Store assets: screenshots, description, keywords.
- [ ] Internal TestFlight → external beta → phased release.
- [ ] Review-compliance checklist: Sign in with Apple present, in-app account deletion present, in-app signup working with the new bot mitigation.

## Phase 8 — Offline tracking & sync (v2)

True offline needs backend support; the current API is online-CRUD shaped. Scope this as its own project:

- [ ] **Client-generated IDs** (UUIDs) for entries/flows so offline-created records are idempotent on upload; backend accepts them.
- [ ] **Delta sync endpoint(s)**: `updated_at`/cursor-based "changes since X" per table, plus tombstones for deletes.
- [ ] **Local store on iOS**: SwiftData (or GRDB if more control is needed); repository pattern in the app so screens don't care whether data came from network or disk.
- [ ] **Write queue + conflict policy**: last-write-wins per field is likely sufficient for a single-user tracker; flows need a rule for "flow started offline while another was running server-side".
- [ ] **Background sync**: BGAppRefreshTask + sync on foreground/network-regain.
- [ ] Server-side cached aggregates (day records, goal percentages) recompute on sync ingest.

## Later / Android

- Android app (Kotlin/Compose) reusing all Phase 1/6/8 backend work; decide then whether to extract a KMP shared core for the sync engine.
- Push notifications / reminders ("you haven't tracked anything today") — needs a backend notification service; mobile-exclusive candidate.
- Mobile-exclusive triggers: NFC tags, geofenced auto-start.

---

## Suggested ordering & sizing

| GitHub milestone | Contents | Rough size |
|---|---|---|
| iOS M1 — Foundations & backend prep | Phase 0 + 1 | ~1–2 weeks of sessions |
| iOS M2 — App foundation | Phase 2 | ~1–2 weeks |
| iOS M3 — Core tracking MVP | Phase 3 | ~2 weeks |
| iOS M4 — Goals & reporting | Phase 4 | ~1–2 weeks |
| iOS M5 — Native features | Phase 5 | ~2–3 weeks |
| iOS M6 — Signup & in-app management | Phase 6 | ~2 weeks |
| iOS M7 — App Store launch | Phase 7 | ~1 week + review time |
| Backlog epic | Phase 8 (offline sync) | ~3–4 weeks (half of it backend) |

Backend items in Phase 1 are the true starting line — they're small, testable within the existing repository/service architecture, and unblock everything else.
