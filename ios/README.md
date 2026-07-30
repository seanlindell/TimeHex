# TimeHex iOS

Native SwiftUI client for TimeHex. Roadmap: [docs/ios-roadmap.md](../docs/ios-roadmap.md); work is tracked in the `iOS M1`–`iOS M7` GitHub milestones.

## Requirements

- Xcode 26 or later (Swift Testing support)
- iOS 17.0 deployment target — runs on any iOS 17+ simulator or device
- No third-party dependencies, and that's deliberate: URLSession, Keychain Services, and Swift Charts cover the roadmap. Think hard before adding a package.

## Building

Open `TimeHex.xcodeproj` in Xcode and run (⌘R), or from the command line:

```bash
cd ios
xcodebuild -project TimeHex.xcodeproj -scheme TimeHex \
  -destination 'platform=iOS Simulator,name=iPhone 17' build
```

Swap the destination for any simulator you have installed (`xcrun simctl list devices available`).

## Testing

Unit tests use **Swift Testing** (`TimeHexTests`); UI tests use **XCTest** (`TimeHexUITests`). Run with ⌘U in Xcode, or:

```bash
cd ios
xcodebuild -project TimeHex.xcodeproj -scheme TimeHex \
  -destination 'platform=iOS Simulator,name=iPhone 17' test
```

## Lint & format

Configs live in this directory (`.swiftlint.yml`, `.swiftformat`). Neither tool is wired into the Xcode build, so builds don't depend on having them installed; CI runs them on iOS pull requests.

```bash
brew install swiftlint swiftformat
cd ios
swiftlint          # lint
swiftformat .      # format in place
```

## Layout

```
TimeHex/
  App/           RootView (auth gate) and the tab shell
  Auth/          Keychain device-token storage, SessionStore, sign-in screen
  Models/        Codable mirrors of the API's view/service models
  Networking/    APIClient, typed errors, environment config, endpoint methods,
                 reachability
  Timezone/      Account-timezone store, day-boundary math, mismatch prompt
  DesignSystem/  Theme tokens, colour parsing, shared components
  Tracking/      The Track tab: TrackingStore, the current-flow screen, today's
                 entries, and the bucket/tag/entry pickers and editors
  Reporting/     The Goals and History tabs and the day-detail screen: goal
                 rings, the month calendar, the bucket doughnut, and the
                 hourly heatmap
```

The Xcode project uses file-system-synchronized groups, so new `.swift` files
under `TimeHex/` are picked up automatically — no `project.pbxproj` edits needed.

## Talking to a local server

Debug builds default to `http://localhost:3000`, so `pnpm dev` in the repo root
is all a simulator needs (loopback requires no App Transport Security
exception). A physical device can't reach the Mac's loopback — point
`APIEnvironment.custom` at the Mac's LAN address instead.

## Identifiers

- Bundle ID: `net.timehex.app` (registered in the Apple Developer portal; never change it)
- App Group (for widgets/Live Activities, later): `group.net.timehex.app`

## Conventions

- The shared `TimeHex` scheme is checked in (`xcshareddata`); per-user `xcuserdata` is gitignored.
- Backend API shapes are documented on the web app's `/apidocumentation` page — most models use PascalCase members (`Id`, `TimeBucketId`), and POST responses use the `ActionResult` envelope (`Success`/`Message`/`ResponseObject`).
- The `Authorization` header carries the **raw** API key — no `Bearer` prefix.
- Wire timestamps decode as `Double`, never `Int`: they are epoch seconds
  (except `ApiKeyView.CreatedAt`, which is milliseconds) and some are fractional.
  Use `Epoch` to convert. See the Phase 2 notes in the roadmap for why.
- The app target defaults to `MainActor` isolation, so non-UI types (models,
  networking, day math) are declared `nonisolated`.
- SwiftLint and SwiftFormat both require trailing commas in multi-line
  collection literals; `swiftformat .` fixes them for you.
