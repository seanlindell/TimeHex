# The browser extension

`extension/` is TimeHex for the browser. Its toolbar popup shows the running
timer (stop it, switch it, tag it, or start one) and today's goals. Its
**triggers** act on the sites you visit: they start, stop or restore a timer,
tag it, redirect or close the tab, send it to a pause page, or notify you.

One source builds for every browser, all on Manifest V3:

| Browser | Build | How it ships |
|---|---|---|
| Chrome, Edge, Brave, Opera, Arc and other Chromium browsers | `pnpm build:chrome` | `.output/chrome-mv3`, or `pnpm zip` for a store upload |
| Firefox 140 and later | `pnpm build:firefox` | `.output/firefox-mv3`, or `pnpm zip` |
| Safari on macOS 14 and later | `pnpm build:safari` | inside **TimeHex for Safari**, the `TimeHexMac` app in `ios/` |
| Safari on iOS and iPadOS 17 and later | `pnpm build:safari` | inside the TimeHex iOS app (`ios/`, target `TimeHexSafari`) |

Safari extensions only ship inside an app, so the Safari build has two
wrappers in `ios/TimeHex.xcodeproj`. See *Safari* below.

## Signing in

The settings page asks for a TimeHex server, `timehex.net` by default. To use
a self-hosted instance, enter its address instead (`timehex.example.com`, or
`http://192.168.1.20:3000` on a home network). Then:

1. **Sign in with your browser** opens `/connect` on that server in a tab. You
   sign in there as usual (password, Google or Apple) and approve the
   extension.
2. The server sends the tab to `/connect/done` with a one-time code. The
   extension reads the code from the tab's address, closes the tab, and
   exchanges the code for an API key (`POST /api/auth/clienttoken`).
   The exchange uses PKCE: only the extension that started the sign-in holds
   the verifier the code needs.
3. If the extension cannot see the tab (Safari without site access, say),
   `/connect/done` shows the code, and you can paste it under the sign-in
   button instead.

The key appears in TimeHex under *Settings › API Keys* as *TimeHex extension
(Browser on Platform)*, and revoking it there signs the extension out. *Use an
API key instead* takes a key you created yourself, with edit access.

The server answers the extension's requests with CORS for extension origins
only (`server/middleware/01.extensionCors.ts`), never with credentials. So the
extension needs no per-site permission for a self-hosted server. A reverse
proxy in front of it must pass `OPTIONS` requests and the `Origin` header
through.

**The server's API version.** Before it opens the sign-in page, the extension
reads `GET /api/version` and refuses a server that is too old for it, or that
no longer supports it, saying which one needs the update. Once signed in it
reads the version again whenever the popup or the account page opens, and
every ten minutes in the background. While the two don't fit, the popup shows
why instead of the timer, synced triggers aren't read or saved, and timer
actions are listed as failed under *Recent activity*; redirects, pauses and the
other tab actions keep working. A read that fails (offline, a timeout) neither
blocks anything nor lifts a mismatch already found. The extension's two numbers
are in `extension/lib/version.ts`, and the rules in `shared/api/changelog.ts`.

**Self-hosting on a local network with Chrome.** Chrome's Local Network Access
rules limit requests from public sites to private addresses. Extensions are
exempt for the hosts they have permission for, and the Chrome build asks for
none. If a Chromium browser refuses to reach a server on a private address,
serve it under a public name with HTTPS (for example through the reverse proxy
the README describes), or use Firefox or Safari. See
[Chrome's announcement](https://developer.chrome.com/blog/local-network-access).

## Triggers

A trigger has:

- **An event.**
  - *Opened*: a tab loads a matching page, coming from one that did not match.
  - *Focused*: the page in front of you becomes a matching one.
  - *Left*: the page in front of you stops being one.
  - *Closed*: the last tab showing a matching page closes or moves away.
- **Pages.** A domain (with its subdomains), an address prefix, text the
  address contains, a wildcard pattern, or a regular expression. Each can also
  have pages to skip.
- **Conditions**, in nested *all* / *any* / *none* groups:
  - the time of day (typed and listed on the clock chosen in your TimeHex
    settings) and the weekday;
  - whether a timer runs, and its bucket, tag or duration;
  - a goal's status or progress today;
  - today's completion percentage;
  - time in a bucket today.
- **Actions**, at most one that changes the timer and one that changes the tab:
  - start, stop or restore a timer, or add a tag to it;
  - redirect the tab, send it to the pause page, or close it;
  - notify you.
- **A cooldown**, so it does not fire again straight away.

A condition the extension cannot check (signed out, or the server unreachable)
counts as unknown, and the trigger does not fire. The rules live in
`shared/triggers/definition.ts`, which the server and the extension both use,
so neither saves a trigger the other would refuse.

**Where a trigger is kept** is chosen per trigger:

- *In my account*: stored in the `browser_triggers` table, so every browser
  signed in to the account runs it. The extension keeps a copy, so it keeps
  working offline, and refreshes it every 15 minutes, when the settings page
  opens, and when the popup's refresh button is pressed.
- *In this browser only*: never leaves the browser.

Settings sets the default for new triggers. *Import and export* moves triggers
between the two places and between browsers as JSON.

Pages are matched inside the browser and never sent to TimeHex; the server
learns only what an action does to the timer. *Recent activity* on the settings
page lists the last 30 things triggers did, and why one did nothing (its
conditions were not met, could not be checked, or an action failed). It is
kept in the browser only.

The background keeps the open tabs' addresses only while a trigger is on.
Chrome's [Limited Use rules](https://developer.chrome.com/docs/webstore/program-policies/limited-use)
allow no more than a feature needs, and `/privacy` states that the extension
follows them, so check both before the extension reads, keeps or sends anything
new.

## Safari

Safari tells an extension a tab's address only on sites the person has allowed
it, so the Safari build asks for every site. After installing, turn the
extension on and allow it on every website:

- **iPhone and iPad:** *Settings › Apps › Safari › Extensions › TimeHex*. The
  TimeHex app's *Settings* tab has a shortcut there on iOS 26.2 and later.
- **Mac:** open *TimeHex for Safari*, then *Open Safari Extension Settings…*.

Then sign in from the extension's settings page (in the popup, the gear
button). Safari has no notifications API, so a *notify* action shows on the
toolbar icon's badge instead.

On iOS, typing an address into Safari's address bar loads it in a new tab that
replaces the old one. The browser reports the old tab closed, then activates a
tab it has never mentioned, already showing the new page. The tracker
(`extension/lib/engine/tracker.ts`) holds the close of the tab in front for a
second (`REPLACEMENT_WINDOW_MS`) and reads the pair as one tab moving to a new
page, so *Opened* triggers fire as they do elsewhere.

## Developing

The extension is its own package, with its own lockfile, built with
[WXT](https://wxt.dev) and Vue. It has no `pnpm-workspace.yaml`, so install it
separately:

```bash
pnpm --dir extension install
pnpm --dir extension dev           # Chrome with the extension loaded, reloading on change
pnpm --dir extension dev:firefox   # The same in Firefox
pnpm --dir extension build         # All three builds, into extension/.output/
pnpm --dir extension typecheck
pnpm --dir extension test          # Vitest: the trigger engine, the runner, sign-in, storage
```

The root `pnpm lint` covers `extension/` too. CI's *Browser extension* job
typechecks, tests and builds it.

- `entrypoints/`: the background, the popup, the settings page and the pause
  page.
- `lib/engine/`: the pure parts of the trigger engine.
  - `tracker.ts` turns tab reports into events.
  - `plan.ts` picks the triggers an event wakes.
  - `conditions.ts` evaluates conditions, each to true, false or unknown.
- `lib/runner.ts`: fetches what the conditions need, then performs the
  actions.
- `lib/connect.ts`, `lib/pkce.ts`: sign-in.
- `lib/storage.ts`: everything kept in browser storage.

`shared/triggers/` and `shared/utils/clockFormat.ts` are imported by relative
path, so they must stay free of Nuxt and Node imports.

`e2e/extension.spec.ts` loads the Chrome build into Chromium against the app
the browser suite runs. It signs in through `/connect`, fires a trigger that
starts a timer and redirects, and stops the timer from the popup. Build it
first with `pnpm --dir extension build:chrome`. Locally the spec skips itself
when there is no build; CI builds it before the browser suite.

**Store packages.** `pnpm --dir extension zip` writes the Chrome and Firefox
packages to `extension/.output/`, and a *sources* zip that goes to Mozilla with
the Firefox one. Reviewers there rebuild the extension from it, following
`extension/README.md`, and the result has to be identical.
`pnpm --dir extension check:sources` does the same, and CI runs it. When it
fails after the extension starts to import another file from outside
`extension/`, add that file to `zip.includeSources` in `wxt.config.ts`.

**Safari.** Build the Safari version before building the iOS or Mac app:

```bash
pnpm --dir extension build:safari
```

The extension targets `TimeHexSafari` (iOS) and `TimeHexSafariMac` (macOS)
copy `extension/.output/safari-mv3` into their bundles
(`ios/Scripts/embed-web-extension.sh`). The script fails when there is no build
and warns when the build is older than the extension's sources. See
`ios/README.md` for the targets and their identifiers. In the iOS Simulator,
Safari can reach a server on the Mac at `http://localhost:<port>`.
