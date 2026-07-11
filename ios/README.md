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

## Identifiers

- Bundle ID: `net.timehex.app` (registered in the Apple Developer portal; never change it)
- App Group (for widgets/Live Activities, later): `group.net.timehex.app`

## Conventions

- The shared `TimeHex` scheme is checked in (`xcshareddata`); per-user `xcuserdata` is gitignored.
- Backend API shapes are documented on the web app's `/apidocumentation` page — most models use PascalCase members (`Id`, `TimeBucketId`), and POST responses use the `ActionResult` envelope (`Success`/`Message`/`ResponseObject`).
