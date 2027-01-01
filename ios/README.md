# TimeHex iOS

Native SwiftUI client for TimeHex. Roadmap: [docs/ios-roadmap.md](../docs/ios-roadmap.md); work is tracked in the `iOS M1`–`iOS M7` GitHub milestones.

## Requirements

- Xcode 26 or later (Swift Testing support)
- iOS 17.0 deployment target — runs on any iOS 17+ simulator or device; the Mac app (*TimeHex for Safari*) targets macOS 14 and the watch app watchOS 10
- Xcode's watchOS platform, because building the app builds the watch app inside
  it: `xcodebuild -downloadPlatform watchOS`, or Xcode → Settings → Components
- Node.js and pnpm, for the Safari extension the app carries (see *Building*)
- No third-party dependencies, and that's deliberate: URLSession, Keychain Services, and Swift Charts cover the roadmap. Think hard before adding a package.

## Building

The app carries the TimeHex Safari extension, which is built from the browser
extension's source in `extension/`. Build that first, from the repository root,
and again whenever the extension changes:

```bash
pnpm --dir extension install
pnpm --dir extension build:safari
```

Then open `TimeHex.xcodeproj` in Xcode and run (⌘R), or from the command line:

```bash
cd ios
xcodebuild -project TimeHex.xcodeproj -scheme TimeHex \
  -destination 'platform=iOS Simulator,name=iPhone 17' build
```

Swap the destination for any simulator you have installed (`xcrun simctl list devices available`).

The watch app is embedded in the iPhone app, so the `TimeHex` scheme builds and
installs both. `TimeHexWatch` builds and runs the watch app alone; see
*The watch app*.

The `TimeHexMac` scheme builds *TimeHex for Safari*, the Mac app that carries
the same extension to Safari on macOS:

```bash
xcodebuild -project TimeHex.xcodeproj -scheme TimeHexMac \
  -destination 'platform=macOS' build
```

`Scripts/embed-web-extension.sh` copies `extension/.output/safari-mv3` into
each extension bundle. It fails the build when that folder is missing, and
warns when it is older than the extension's sources. Turning the extension on,
and the rest of how it works, is in
[docs/browser-extension.md](../docs/browser-extension.md).

## Testing

Unit tests use **Swift Testing** (`TimeHexTests`); UI tests use **XCTest** (`TimeHexUITests`). Run with ⌘U in Xcode, or:

```bash
cd ios
xcodebuild -project TimeHex.xcodeproj -scheme TimeHex \
  -destination 'platform=iOS Simulator,name=iPhone 17' test
```

## Lint & format

Configs live in this directory (`.swiftlint.yml`, `.swiftformat`). Neither tool is wired into the Xcode build, so builds don't depend on having them installed; CI runs them on iOS pull requests.

CI pins SwiftFormat to one release (`SWIFTFORMAT_VERSION` in `.github/workflows/ios-ci.yml`), because each release adds rules that fail on code the previous one accepted. Format with that same version — `swiftformat --version` should match — or CI may disagree with your machine. The workflow says how to move the pin.

```bash
brew install swiftlint swiftformat
cd ios
swiftlint          # lint
swiftformat .      # format in place
```

## Layout

Six source folders, six products: the app, with a widget extension, a Safari
extension and the watch app inside it, and a Mac app with the same Safari
extension inside it.

```
TimeHex/                 the app target
  App/           RootView (auth gate), the tab shell, the account settings, the
                 Siri phrase list
  Auth/          SessionStore, sign-in screen, Sign in with Apple, the server
                 picker, deleting the account
  Intents/       BucketEntity, TagEntity, and the intents Siri and Shortcuts use
  Networking/    Reachability (NetworkMonitor)
  Timezone/      Account-timezone store, mismatch prompt, and the store for the
                 account's other settings, its 12/24-hour clock among them
  DesignSystem/  The app's own pieces: the hexagon score, the day band, bucket
                 tiles and bars, panels and buttons, entry rows, the logo
  Tracking/      The Track tab: TrackingStore, the current-flow screen, today's
                 entries, and the bucket/tag/entry pickers and editors
  Reporting/     The Goals and History tabs and the day-detail screen: goal
                 rows, the month calendar, and the hourly heatmap
  Management/    Bucket, tag, goal, and goal-override lifecycles: one store per
                 kind, their list and form screens, and the shared form fields
                 (code/colour, duration wheels)
  Watch/         The iPhone's end of the link to the watch app

TimeHexShared/           compiled into the app, the widgets and the watch app
  Models/        Codable mirrors of the API's view/service models
  Networking/    APIClient, typed errors, the server picker's address parsing,
                 reachability probe and stored selection, endpoint methods
  Auth/          Keychain device-token storage (shared access group)
  DesignSystem/  The palette and the theme tokens, what is painted from a
                 picked colour, duration/gradient formatting, bucket chips
  Fonts/         Manrope and its license
  Intents/       The intents widget buttons run
  LiveActivity/  ActivityKit attributes, the start/update/end controller, and
                 the background poll that keeps a showing activity current
  Shared/        App Group access, the cached TrackingSnapshot, bucket recents,
                 the widget refresh policy
  Timezone/      Day-boundary math and times of day in the account's clock
  Watch/         The watch app's logic: its session, its timer and day stores,
                 and the messages it exchanges with the iPhone. Shared so that
                 TimeHexTests can test it

TimeHexWatch/            the watch app target: its screens, and the watch's end
                 of the link to the iPhone

TimeHexWidgets/          the widget extension target
                 The two Home Screen widgets, the Live Activity views, and the
                 timeline provider that feeds them

TimeHexSafari/           the Safari extension targets, TimeHexSafari (iOS) and
                 TimeHexSafariMac (macOS): a native handler that does nothing,
                 around the web extension the build copies in from extension/

TimeHexMac/              the Mac app target (TimeHexMac, product "TimeHex for
                 Safari"): one window that says whether the extension is on
                 and opens Safari's settings for it
```

The Xcode project uses file-system-synchronized groups, so new `.swift` files
under any of them are picked up automatically — no `project.pbxproj` edits
needed. A file in `TimeHexShared/` is compiled into all three modules, so it must
not depend on anything app-only. The watch has no Live Activities or
widgets of ours: a shared file that serves them goes on the `TimeHexWatch`
target's exception list (Target Membership in Xcode), as the Live Activity ones
are.

**One thing that must stay app-only:** `AppEntity` types (`BucketEntity`).
Compiling one into both bundles stops the system registering it at all, and
every intent that takes it fails with "could not run because an internal error
occurred". Widget buttons use intents whose parameters are primitives.

## The watch app

Two screens, one above the other: the running timer (start, stop, switch bucket)
and a day (its score, goals and entries, with arrows to earlier days). Editing
buckets, tags, goals, settings and entries stays on the other clients. There is
no complication yet.

- **It signs in through the iPhone.** The watch app asks the iPhone app for its
  device token and server address over WatchConnectivity, and keeps the token in
  the watch's own Keychain. The token is only ever in a live reply;
  what WatchConnectivity stores (the application context) says who is signed in
  and nothing more. After that the watch talks to the server directly, so it
  works without the iPhone nearby.
- **It is the iPhone's session, not one of its own.** Both use the same device
  token, so signing out on the iPhone, or revoking its key on the web, ends
  the watch's session too. The watch never revokes it, and has no
  sign-out. On a 401 it forgets the token and asks the iPhone again.
- **After a change on the watch** it tells the iPhone, which wakes and updates
  the Live Activity, the widgets and an open Track tab. Out of reach, the iPhone
  finds out at its next read, as it does for a change made on the web.
- **It checks the server's API version** as the app does, with the same two
  numbers.

`TimeHexTests` covers the session and the stores. To run the real thing, pair
simulators (`xcrun simctl pair <watch> <iphone>`), then run `TimeHex` on the
iPhone and `TimeHexWatch` on the watch; the iPhone simulator doesn't install the
watch app by itself. WatchConnectivity in the Simulator is slow: a message can
take 20 seconds, and the iPhone sometimes reports the watch app as not
installed, which makes the watch miss a sign-in until it is opened again.
After changing which watch is paired, restart the iPhone simulator.

## Choosing a server

TimeHex is self-hostable, so the server is a user setting rather than a build
constant — **in release builds too**. The picker is on the sign-in screen (under
"Server: …") and in Settings, and both show the current address, because on a
self-hosted instance "wrong password" and "right password, wrong server" look
identical from the sign-in form.

- **The default is `https://timehex.net`** — nothing is stored until someone
  chooses otherwise, so the hosted app keeps following it, and so would a future
  change of address.
- **The address is validated, then probed** before anything is saved: a bare
  host gets `https://`, trailing slashes and query strings are trimmed, and
  `GET /api/auth/signup` has to answer as TimeHex. Unreachable hosts and hosts
  that answer with something else are reported differently, because only one of
  them is worth retrying.
- **The API version has to fit** (`GET /api/version`; the rules are in
  `shared/api/changelog.ts`, the app's two numbers in `ServerCompatibility.swift`).
  The picker refuses a server that doesn't fit, naming what it needs, and the
  app asks again before it sends credentials, whenever it comes to the front
  and when a connection returns. While the two don't fit, an update screen
  replaces the app, signed in or not; nobody is signed out. A read that fails
  neither blocks the app nor lifts a mismatch already found. Widgets, Siri
  and the background refresh don't check.
- **HTTPS is required off the local network.** `NSAllowsLocalNetworking`
  (`TimeHex/Info.plist`) lets plain HTTP reach loopback, `.local`, unqualified
  names, and the private IPv4 ranges, which covers a LAN box; App Transport
  Security still refuses `http://` to a public host, and the picker says so
  rather than letting it time out.
- **Switching servers signs you out**, after a confirmation. The device token
  was minted by the server being left, and the cached widget snapshot and Live
  Activity belong to that account.
- The choice lives in the App Group (`ServerSelection`), so the widget
  extension and the App Intents follow the app rather than keeping their own
  idea of where the account is.

`APIEnvironment.default` resolves all of that; nothing should hardcode a base
URL.

### Google sign-in

**Continue with Google** appears when the selected server reports both `Google`
and `NativeConnect` at `/api/auth/providers`. It uses that server's web OAuth
client. Check the account, choose **Connect**, then **Return to TimeHex**.
The active system authentication session receives the callback without a
global URL handler. The app checks the state and trades the one-time code
and PKCE verifier for a device key on the server it started with.

### Local development

Debug builds fall back to `http://localhost:3000` when no server has been
chosen, so `pnpm dev` in the repo root is all a simulator needs. A physical
device can't reach the Mac's loopback — enter the Mac's LAN address in the
picker instead.

Development verification emails use an `https://localhost:3000` link because
the browser auth flow is normally tested with `pnpm ssl-dev`. When the iOS app
is pointed at the plain-HTTP `pnpm dev` server, paste that complete link into
the verification screen; the app extracts the token without opening the URL.

## Building a fork

Signing identity lives in [`Config/TimeHex.xcconfig`](Config/TimeHex.xcconfig),
not in `project.pbxproj`. To build under your own Apple Developer account, copy
the example and change **two values**:

```bash
cd ios
cp Config/Local.xcconfig.example Config/Local.xcconfig
```

| Value | What to put there |
|---|---|
| `TIMEHEX_DEVELOPMENT_TEAM` | Your 10-character team ID (Apple Developer portal → Membership) |
| `TIMEHEX_BUNDLE_ID_PREFIX` | A reverse-DNS prefix you own, e.g. `com.example.timehex` — bundle IDs are globally unique, so `net.timehex` won't register under your team |

`Config/Local.xcconfig` is gitignored and is included at the end of
`TimeHex.xcconfig`, so its assignments win without touching a tracked file. The
widget extension, the Safari extension, the watch app, the Mac app, both test targets, the App
Group, and the keychain access group are all derived from those two values —
nothing else needs editing.

A fork pointing the app at its own server also wants `TIMEHEX_ASSOCIATED_DOMAIN`
(see "Choosing a server" above for the runtime half of that).

## Releasing to TestFlight

Uploading needs a Mac whose Xcode is signed in to the team in
`Config/TimeHex.xcconfig`.

1. Build the Safari extension (see *Building*). Archiving copies whatever is in
   `extension/.output/safari-mv3`, and only warns when it is out of date.
2. If the build relies on a server change, deploy that first.
3. In Xcode, choose the `TimeHex` scheme and **Any iOS Device**, then
   **Product → Archive**.
4. In the Organizer, choose **Distribute App → App Store Connect**. Leave
   *Manage Version and Build Number* on: App Store Connect refuses a build
   number it has seen for the same version, and Xcode then picks the next one.
   A "TestFlight Internal Only" build can never go to external testers.
5. In App Store Connect, add the build to its tester groups. A build can be
   tested for 90 days.

Two answers App Store Connect wants are in the project, and have to stay true:

- `TimeHexShared/PrivacyInfo.xcprivacy`, the privacy manifest, goes into the app
  and the widget extension. Update it when the app collects something new or
  starts using another of Apple's
  [required-reason APIs](https://developer.apple.com/documentation/bundleresources/describing-use-of-required-reason-api),
  and keep it in step with `/privacy` and the App Privacy answers.
- `ITSAppUsesNonExemptEncryption` in `TimeHex/Info.plist` says the app uses no
  encryption beyond what iOS provides.

## Identifiers & capabilities

Every identifier below is derived from the two xcconfig values; the defaults are:

- Bundle ID: `net.timehex.app` (registered in the Apple Developer portal; never change it for the shipping app)
- Widget extension bundle ID: `net.timehex.app.widgets`
- Safari extension bundle ID: `net.timehex.app.safari`, on iOS and macOS alike
- Watch app bundle ID: `net.timehex.app.watchkitapp`. It has to start with the
  iPhone app's; it needs no capabilities of its own
- Mac app bundle ID: `net.timehex.app`, the same as the iOS app's, as Apple's
  Safari extension template sets it up: one App Store record (universal
  purchase) and one extension across a person's devices. The Swift code finds
  the extension by appending `.safari` to the app's identifier, so keep that
  suffix.
- App Group: `group.net.timehex.app` — the widgets' cached snapshot and the bucket recents
- Keychain access group: `$(AppIdentifierPrefix)net.timehex.app` — the device token, so the widget can authenticate as the same device
- Associated Domain: `applinks:timehex.net` — opens `/verifyemail` links from signup emails in the app

The App Group and the keychain group reach Swift through `Info.plist` entries
(`TimeHexAppGroupIdentifier`, `TimeHexKeychainAccessGroup`) that `AppGroup` reads
at runtime, because the same strings have to be signed into the entitlements and
a build setting isn't readable from code. Change them in the xcconfig and both
sides move together.

The App Group and Keychain Sharing entitlements are on the app and the widgets; Associated
Domains is app-only. Simulator builds don't need anything set up for them, but
the **first device build** requires the App ID to carry App Groups, Keychain
Sharing, Sign in with Apple, and Associated Domains, and the group itself to
exist. Xcode's automatic signing normally updates these on the first device
run; confirm the capabilities on `net.timehex.app` in the Apple Developer portal
if profile generation reports a mismatch.

**Background App Refresh** is the fourth capability, declared in
`TimeHex/Info.plist` rather than the entitlements: `UIBackgroundModes: fetch`
and one `BGTaskSchedulerPermittedIdentifiers` entry,
`$(TIMEHEX_APP_BUNDLE_ID).flow-refresh`, which `FlowRefreshTask` reads back at
runtime. While a Live Activity is showing, the app keeps one refresh request
pending so iOS re-reads the flow every few minutes with the app closed; see
`FlowRefreshTask` for what iOS does and doesn't allow. **The Simulator cannot
test it**: `BGTaskScheduler.submit` there fails with `.unavailable` even with
Background App Refresh on, so nothing is ever pending to simulate. On a device,
run the app from Xcode with an activity showing, pause, and:

```
e -l objc -- (void)[[BGTaskScheduler sharedScheduler] _simulateLaunchForTaskWithIdentifier:@"net.timehex.app.flow-refresh"]
```

The server exposes the universal-link association at
`/.well-known/apple-app-site-association`. Production email links open the app
after that route is deployed and Apple's CDN has refreshed it. Localhost cannot
be an Associated Domain, so the verification screen also accepts a pasted link
or token for simulator testing.

## Conventions

- The shared `TimeHex`, `TimeHexMac` and `TimeHexWatch` schemes are checked in (`xcshareddata`); per-user `xcuserdata` is gitignored.
- Backend API shapes are documented on the web app's `/apidocumentation` page — most models use PascalCase members (`Id`, `TimeBucketId`), and POST responses use the `ActionResult` envelope (`Success`/`Message`/`ResponseObject`).
- The `Authorization` header carries the **raw** API key — no `Bearer` prefix.
- Wire timestamps decode as `Double`, never `Int`: they are epoch seconds
  (except `ApiKeyView.CreatedAt`, which is milliseconds) and some are fractional.
  Use `Epoch` to convert. See the Phase 2 notes in the roadmap for why.
- The app target defaults to `MainActor` isolation, so non-UI types (models,
  networking, day math) are declared `nonisolated`.
- Anything that changes a bucket, tag, or goal goes through a management store
  and `CatalogMutating.perform`, which bumps `CatalogRevision`. The Track and
  Goals tabs cache those lists for the life of the session, so a write that
  skips it leaves a renamed bucket showing its old name until the next launch.
- SwiftLint and SwiftFormat both require trailing commas in multi-line
  collection literals; `swiftformat .` fixes them for you.
- Nothing counts seconds on a timer. Elapsed time in a widget, on the Lock
  Screen, or in the Dynamic Island is `Text(timerInterval:)`, which the system
  advances — a timeline entry or Live Activity update per second would blow
  WidgetKit's daily budget in under a minute.

## Look and theme

The app looks like the web app and behaves like an iPhone app: the web's
colours, typeface, hexagon and day band, inside the system's tab bar, lists,
sheets and swipe actions.

- **One `Palette` holds every colour the app paints with**, light and dark, under
  the web's names (`main.css`). Read them through `Theme.Colors`; a screen never
  names a colour of its own. `.themed(palette)` on the root view recolours
  everything below it, and hands the palette to the window for the sheets, so a
  second theme is a second `Palette`. The widgets draw with the default one: a chosen theme would reach
  them through the App Group, as the tracking snapshot does.
- **A colour somebody picked** (bucket, tag, goal) is data, not theme. Fills use
  it as it is; text uses `ink`, a border uses `edge` and a background uses the
  tint (`UserColor.swift`), which keep it readable on any palette.
- **The score gradient** is the web's `getGradientColor` in both modes.
- **Type** is Manrope through `Theme.Typography`, which scales with Dynamic
  Type. At accessibility sizes a row stacks instead of truncating.
- **The Google sign-in button** is Google's design, not the theme's: its logo,
  Google Sans and its own light and dark colours (`GoogleSignInButton.swift`). Follow
  [its guidelines](https://developers.google.com/identity/branding-guidelines)
  when you change it. The font file holds only the basic Latin letters.
- `TimeHexShared` also compiles into the watch app, which keeps its own look
  behind `#if os(watchOS)`.
- `ThemeTests` checks the palette's contrast and that a palette reaches the
  screen and the sheets.

## Simulator caveats

One App Intents path can't be tested in the Simulator, because `linkd` can't
derive a bundle identity for an ad-hoc-signed build (`Unable to get teamId from
net.timehex.app` in the device log): running an intent from an **App Shortcut
tile or a Siri phrase** fails with "Unable to run App Shortcut" for every
intent, with or without parameters.

It works on a device. Everything else does work in the Simulator, including the
widgets, their interactive buttons, and the Live Activity's Stop button, which
run the same `perform()` as the Siri path. On iOS 27.2 so does a shortcut built
in the Shortcuts editor and run there, **`AppEntity` parameters** (a bucket,
tags) included; earlier runtimes reported an internal error for those.
