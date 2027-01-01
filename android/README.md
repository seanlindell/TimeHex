# TimeHex Android

Native Kotlin and Jetpack Compose client for TimeHex. It follows the iOS app
(`../ios`) screen for screen: the same four tabs, the same forms and copy, and
the same rules about servers, tokens and the account's timezone. Where iOS uses
a system feature Android doesn't have, the app uses the nearest Android one
(see _Parity with iOS_ below).

## Requirements

- JDK 17 (the Android Gradle plugin runs on it)
- The Android SDK with `platforms;android-37.2` and `build-tools;36.0.0`
- Android 8.0 (API 26) or later on the device; `targetSdk` is 36
- No Android Studio needed: everything below runs from a terminal

Dependencies are AndroidX and kotlinx only (Compose, Material 3, Glance,
WorkManager, kotlinx.serialization, coroutines). HTTP is `HttpURLConnection`,
on purpose: one fewer thing to keep current. Versions live in
`gradle/libs.versions.toml`.

### Setting up a Mac without Android Studio

```bash
brew install openjdk@17
brew install --cask android-commandlinetools
export JAVA_HOME=/opt/homebrew/opt/openjdk@17
export ANDROID_HOME=~/Library/Android/sdk
sdkmanager --sdk_root=$ANDROID_HOME --install "cmdline-tools;latest" \
  platform-tools emulator "platforms;android-37.2" "build-tools;36.0.0" \
  "system-images;android-36;google_apis;arm64-v8a"
yes | sdkmanager --sdk_root=$ANDROID_HOME --licenses
echo "sdk.dir=$ANDROID_HOME" > android/local.properties   # gitignored
```

## Building and testing

```bash
cd android
./gradlew assembleDebug                      # app/build/outputs/apk/debug/app-debug.apk
./gradlew lintDebug testDebugUnitTest        # what CI runs, with assembleDebug
```

Lint fails on any warning, like `pnpm lint`. The unit tests (`app/src/test`)
are plain JVM tests: the API client, the session store, the snapshot store,
day boundaries, goal drafts, address and code validation, and the bundled
timezone table. They run against fakes of the HTTP transport and the
preferences, so they need neither a device nor a server.

## Running it

```bash
avdmanager create avd -n TimeHex_API36 -d pixel_8 \
  -k "system-images;android-36;google_apis;arm64-v8a"
emulator -avd TimeHex_API36 &
adb install -r app/build/outputs/apk/debug/app-debug.apk
```

Debug builds fall back to `http://10.0.2.2:3000` when no server has been
chosen: that is the emulator's name for the host's loopback, so `pnpm dev` in
the repo root is all it needs. A physical device can't reach the Mac's
loopback; enter the Mac's LAN address in the server picker instead. Release
builds default to `https://timehex.net`.

## Releasing to Google Play

Play signs what people install with a key Google holds. An upload is signed with
our own _upload key_, which only proves who sent it: Google can replace a lost
one from Play Console.

### Once per machine: the upload key

It lives in `~/.timehex`, outside the checkout, so every worktree finds it and
no commit can include it:

```bash
mkdir -p ~/.timehex && chmod 700 ~/.timehex
export UPLOAD_PASS=$(openssl rand -hex 24)
$JAVA_HOME/bin/keytool -genkeypair -keystore ~/.timehex/android-upload.jks \
  -storetype PKCS12 -alias upload -keyalg RSA -keysize 4096 -validity 10000 \
  -dname "CN=TimeHex Android upload" -storepass:env UPLOAD_PASS &&
  (umask 077 && printf 'storeFile=android-upload.jks\nstorePassword=%s\nkeyAlias=upload\n' \
    "$UPLOAD_PASS" > ~/.timehex/android-upload.properties)
unset UPLOAD_PASS
```

Back both files up in a password manager. On another machine, copy them instead
of making a new key: Play accepts only the upload key it knows.
`TIMEHEX_ANDROID_UPLOAD_KEY` names a different properties file, and `storeFile`
is relative to it. Without a properties file, a release build still works but is
unsigned, and Play refuses it.

### Every release

1. If the build relies on a server change, deploy that first.
2. Raise `versionCode` in `app/build.gradle.kts` by one. Play refuses a number it
   has seen, on any track. Change `versionName` when testers should see a new
   version.
3. Build the bundle, and check that the last command says `jar verified`:

   ```bash
   ./gradlew lintDebug testDebugUnitTest bundleRelease
   $JAVA_HOME/bin/jarsigner -verify app/build/outputs/bundle/release/app-release.aab
   ```

4. In Play Console, open **Test and release > Testing > Internal testing**,
   choose **Create new release**, and upload `app-release.aab`.

The release build is shrunk by R8 and the debug build is not, so try a release
build on an emulator or a phone before sending it out: `./gradlew assembleRelease`
makes an installable APK. A phone that has a build with another signature
(a debug APK, or one signed with the upload key instead of Play's) has to
uninstall it before it can install the app from Play.

## Choosing a server

The same rules as the iOS app, because TimeHex is self-hostable:

- The picker is on the sign-in screen ("Server: …") and in Settings, and both
  show the current address.
- Nothing is stored until someone picks a server, so the default can move.
- An address is normalized, then probed (`GET /api/auth/signup` has to answer as
  TimeHex) before it is saved. A host that can't be reached and a host that
  answers as something else get different messages.
- **The API version has to fit** (`GET /api/version`; the rules are in
  `shared/api/changelog.ts`, the app's two numbers in `ServerCompatibility.kt`).
  The picker refuses a server that doesn't fit, naming what it needs, and the
  app asks again before it sends credentials, whenever it comes to the front
  and when a connection returns. While the two don't fit, an update screen
  replaces the app, signed in or not; nobody is signed out. A read that fails
  neither blocks the app nor lifts a mismatch already found. Widgets, the
  notification's actions and the background refresh don't check.
- Plain `http://` is only accepted for loopback, `.local`, unqualified names and
  the private address ranges (`ServerAddress.isLocalNetworkHost`). The platform
  allows cleartext (`res/xml/network_security_config.xml`) because its config
  can't express address ranges, so the app enforces the rule itself.
- Switching servers signs you out, after a confirmation.

## The running-flow notification

It is ongoing, but Android 14 and later let it be swiped away. A swiped
notification stays away while that flow runs: the background poll, the widgets
and a refresh never bring it back on their own. Opening the app brings it back,
and the next flow shows it again (`FlowNotificationState`).

## Automation

There is no push channel yet (#205), so a flow started or stopped somewhere
else reaches the phone at the next poll: usually within 15 or 30 minutes, later
while the phone dozes or is offline, since Android decides when the poll runs. An
automation app can ask for a read straight away, for instance right after it
starts a flow through the API, by sending a broadcast:

| Field   | Value                              |
| ------- | ---------------------------------- |
| Action  | `net.timehex.app.action.REFRESH`   |
| Package | `net.timehex.app`                  |
| Target  | Broadcast receiver                 |

In Tasker that is a *Send Intent* action with those three fields. From a
computer: `adb shell am broadcast -a net.timehex.app.action.REFRESH -p net.timehex.app`.
Android delivers it only when the package is set.

It schedules the same read the background poll makes, as soon as there is a
network, and updates the notification and the widgets. Any app on the phone can
send it, so that is all it does (`AutomationRefreshReceiver`): it changes no
timer, tells the sender nothing and does nothing while signed out. It is also
paced: one request every 10 seconds reads at once, and the requests in between
are answered by one read at the end of those 10 seconds. Like the poll, it
leaves a swiped notification away unless the flow changed.

On Android 13 and later the notification needs TimeHex's notification
permission. The app asks once, the first time it starts a flow or shows one
running.

## Layout

One module, `app`, in package `net.timehex.app`:

```
api/         ApiClient, the HTTP transport, typed errors, the endpoints, and
             the server picker's address parsing, probe and stored selection
auth/        SessionStore (sign-in, signup, verification, sign-out) and the
             Keystore-encrypted device token
model/       kotlinx.serialization mirrors of the API's view and service models
time/        DayBoundary, the account timezone store and the store for the
             account's other settings, its clock among them
tracking/    TrackingStore (the Track tab's state) and entry drafts
manage/      Bucket, tag and goal stores, and GoalDraft
reporting/   The Goals, History and day-detail stores
sync/        The snapshot the widgets and notification draw from, FlowActions
             (start/stop/refresh from outside the app), bucket recents
notify/      The running-flow notification and its actions
widget/      The two Glance home screen widgets
work/        The WorkManager poll that keeps the notification and widgets current,
             and the receivers that ask for a read now (reboot, automation)
shortcut/    Launcher shortcuts: the static Stop/Start ones and one per recent bucket
ui/          Compose screens: auth, track, reporting, manage, settings, and the
             shared components, theme and per-tab navigation
```

`AppGraph` holds the process-wide objects. Widgets, notification actions and the
background poll run in the app's own process on Android, so they share it with
the screens instead of rebuilding their own.

`app/src/main/assets/timezone_aliases.json` is a copy of
`shared/utils/timezoneAliases.json`. CI and `pnpm test` both fail when the two
differ, so edit the shared file and copy it over.

## Look and theme

The app looks like the web app and behaves like an Android app: the web's
colours, typeface, hexagon and day band, inside Material 3's navigation bar, app
bars, menus and dialogs.

- **One `Palette` holds every colour the app paints with**, light and dark, under
  the web's names (`main.css`). `TimeHexAppTheme(palette)` hands it to the screens
  as `TimeHexTheme.colors` and fills Material's colour scheme from it, so a
  second theme is a second `Palette`. Dynamic colour (Material You) is off: the
  account's theme decides, not the wallpaper.
- **A colour somebody picked** (bucket, tag, goal) is data, not theme. Fills use
  it as it is; text uses `ink`, a border uses `edge` and a background uses the
  tint (`UserColor.kt`), which keep it readable on any palette.
- **The score gradient** is the web's `getGradientColor` in both modes.
- **Type** is Manrope through `MaterialTheme.typography`. From 1.5× text on, a
  row stacks instead of truncating. Check a new screen at 200% and at 320dp.
- **The Google sign-in button** is Google's design, not the theme's: its logo,
  Google Sans and its own light and dark colours (`GoogleSignInButton.kt`). Follow
  [its guidelines](https://developers.google.com/identity/branding-guidelines)
  when you change it. The font file holds only the basic Latin letters.
- `ThemeTest` checks the palette's contrast.

## Google sign-in

**Continue with Google** appears when the selected server reports both `Google`
and `NativeConnect` at `/api/auth/providers`. The server uses its existing web
OAuth client. Sign in in the Custom Tab, check the account, choose **Connect**,
then **Return to TimeHex**. That link targets the `net.timehex.app` package.
The app checks the state and exchanges the one-time code with its in-memory
PKCE verifier. If Android closed the app in the meantime, start again.

## Parity with iOS

| iOS                                       | Android                                                                                                                                                                       |
| ----------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Live Activity and Dynamic Island          | An ongoing notification with a chronometer and Stop and Refresh actions, promoted to a status-bar chip on Android 16 and later. It comes back after a reboot or an app update |
| BGTaskScheduler refresh                   | WorkManager: every 15 minutes while a flow runs, every 30 when idle                                                                                                           |
| WidgetKit (current flow, goal completion) | Glance widgets with the same content and quick-start buttons, and sample-data previews in the widget picker on Android 15 and later                                           |
| Siri and Shortcuts phrases                | Launcher shortcuts (long-press the icon): Stop tracking, Start tracking, and "Start \<bucket\>" for the three most recent buckets. They run without opening the app           |
| Universal Links for `/verifyemail`        | An auto-verified App Link for `https://timehex.net/verifyemail`                                                                                                               |
| Keychain device token                     | An AES-GCM key in the Android Keystore encrypting the token in app preferences                                                                                                |

### Not on Android yet

- **Sign in with Apple** is tracked in #387.
- **App Link verification** needs `https://timehex.net/.well-known/assetlinks.json`
  listing the certificate Play signs with (Play Console's app signing page shows
  it), not the upload key's. Until it exists, a verification link opens in the
  browser, and pasting it into the verification screen works as on iOS.
- **Live updates are polled, not pushed**, as on iOS: there is no push service
  on the server.
- `targetSdk` stays at 36 until the app has been checked against 37's behaviour
  changes.
