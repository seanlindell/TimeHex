# Cockpit — an instrument panel for your day

Design exploration B of three, on branch `ui-design-cockpit`. Frontend only: no
endpoint, data shape, schema or test was changed.

## Concept

TimeHex as a dense, dark, keyboard-first instrument panel. A cockpit keeps its
primary instruments in view whatever the pilot is doing, so every logged-in page
carries the day's live status in a fixed panel on the left: the running timer as
an instrument, today's completion as a dial, each goal as a thin gauge with its
minimum and maximum marked, and the navigation underneath. The page beside it is
the secondary display: a log, a heat grid, a table, a form.

One variable typeface, Recursive, carries both voices. Its mono axis with
tabular figures sets every readout (the clock, durations, times, percentages,
codes, calendar numbers), and its sans axis sets the interface text. The colours
follow instrument conventions rather than the brand: amber for the primary
readout and controls, green for "on target", red for "over" or "failed". Bucket,
tag and goal colours stay the user's own and are the only other hues on screen.
Surfaces layer by luminance (a panel is one step lighter than what it sits on)
and never by shadow. Dark is the default; the light mode, "daylight", is the
same panel in a lit room.

## Tokens

Defined in `app/assets/css/main.css`; the semantic aliases (`primary`, `neutral`,
`success`, `error`) are mapped in `app/app.config.ts`.

| Token | Dark (default) | Daylight |
|---|---|---|
| Background (`--ui-bg`) | `#0E1517` | `#EEF2F1` |
| Panel (`--ui-bg-muted`, `.panel`) | `#141E21` | `#F8FAF9` |
| Raised panel (`--ui-bg-elevated`, `.panel-raised`) | `#1B282C` | `#FFFFFF` |
| Track / accented fill (`--ui-bg-accented`) | `#26363B` | `#D5DEDB` |
| Line (`--ui-border`) | `#26363B` | `#D5DEDB` |
| Stronger line (`--ui-border-accented`) | `#34474D` | `#B7C5C1` |
| Text (`--ui-text`) | `#E4ECEA` | `#101A1C` |
| Muted text (`--ui-text-muted`) | `#8FA3A0` | `#52655F` |
| Dimmed text (`--ui-text-dimmed`) | `#80948F` | `#5F726D` |
| Primary amber (`--ui-primary`) | `#F5B541` | `#8F6200` |
| On target (`--ui-success`) | `#2ED3A3` | `#0B7D5C` |
| Over / failed (`--ui-error`) | `#FF6B6B` | `#C8323B` |
| Text on a solid amber or red button | `#0E1517` | `#FFFFFF` |

Two daylight values differ from the brief, because the measured contrast proved
them short of 4.5:1 as text: amber `#9A6A00` reads 4.19:1 on the daylight
background and became `#8F6200` (4.75:1), and green `#0E8C68` reads 4.03:1 on the
panel and became `#0B7D5C` (4.88:1). Buttons use the same amber with white text
(above 4.7:1) rather than the optional `#B47A0A` with dark text, so a link and a
button are one colour. Dimmed text was lifted in both modes for the same reason.

| | |
|---|---|
| Typeface | Recursive Variable, bundled from `@fontsource-variable/recursive` (`full.css`: all five axes). No network at runtime. |
| `.readout` | `"MONO" 1, "CASL" 0`, `tabular-nums slashed-zero`. Every number, time, duration, percentage and code. |
| `.ui-text` | `"MONO" 0, "CASL" 0`. The default for everything else (set on `html`). |
| Scale | Page title 20px / 600. Section and card titles 14–16px / 600. Body 14px. Captions 12px. Timer clock 38px, stat readouts 20–30px, table readouts 14px, micro labels 10–11px. Landing headline 36–48px. |
| Radius | 4px on every control and surface (`--ui-radius` and the Tailwind radius scale collapsed to it). |
| Lines | 1px. Shadows are zeroed in the theme. |
| Status bar | 2px along the top edge of the timer instrument, in the bucket colour; the line colour when idle. |
| Focus | `.focus-ring`: 2px amber outline, 2px offset, on every raw link and button. |

## Behaviour changes

- **A status panel on every logged-in page** replaces the top header and the
  sidebar. It holds the timer instrument (clock, bucket code, description, tags,
  Stop / Switch / Adjust / Split, "since 08:12"), the Today gauges, the
  navigation with shortcut hints, the colour-mode toggle, the username and
  Logout. The account popover is gone.
- **Today gauges on every page.** The panel reads `/api/composite/day` for the
  account's today (`useAccountTimezone`), refreshes with everything else after a
  timer action, and once a minute. A goal's name opens the goal.
- **Command palette, ⌘K / Ctrl+K.** "Start timer" or "Switch to" (one item per
  bucket, in its colour; choosing one calls `/api/flow/new` at once with no
  description and no tags), "Go to" (every page) and "Create" (entry, bucket,
  goal, tag). `⌘D`, `⌘B`, `⌘G` and `⌘S` still work.
- **Quick-switch row** on the dashboard: one click on a bucket chip starts the
  timer or switches it, again with no description or tags. The running bucket
  is highlighted and shows the clock. The Start/Switch dialog remains the path
  that takes a description and tags.
- **Phone layout.** Below `md` the panel becomes a top status bar (clock, bucket
  code, day percentage) and a bottom navigation bar (Dashboard, Day, Month,
  Query, More). "Status" opens a sheet with the instrument and the gauges.
- **Dark by default.** A visitor who has never chosen gets the dark panel
  (`colorMode.preference` in `nuxt.config.ts`); it used to follow the system.
- **Day page.** The donut and the distribution card are replaced by a 24-bar
  activity strip (minutes per hour, painted with the hour's dominant bucket,
  computed in the browser from the entries), the goal gauges, a completion dial
  and a stacked composition bar. Entries are a log table whose rows link to the
  entry; times are 24-hour.
- **Month page.** The calendar is a seven-column heat grid at every width (it
  was two columns on a phone). A cell's tint is its completion; the number
  follows the account's Day Completion style; each goal is a tick in the goal's
  colour when met and red when missed, with the detail in a tooltip and in the
  screen-reader text rather than as lines of text. The hourly heatmap is open by
  default, so it fetches on load.
- **Catalog pages** are tables with a "New" button; deleted buckets are a
  collapsible table showing how many entries each still holds.
- **Forms.** One layout (label above field, 36rem, actions below, the
  destructive one set apart). Each form gained a Cancel button. The goal form
  shows Delete only for an existing goal. Bucket, tag and goal forms preview the
  code in the chosen colour.
- **Tags** are chips with a colour dot and the code in the normal text colour,
  because a dark tag colour was unreadable as text on the dark panel.
- **Query page.** Results are readouts (entries, total duration, most common
  bucket), a breakdown card and a log list; timestamps are compact
  (`5 Oct 09:00`).
- **API documentation** gained a real `h1`, `h2` section headings, the wordmark
  and the colour-mode toggle. Its content is unchanged.
- The dashboard's "Current Flow" widget now duplicates the panel's instrument;
  it is kept so saved dashboards still render.

## State of the work

Finished, and looked at in a browser in the dark mode at 1440px:

- Tokens, typeface, the shell, the status panel, the phone bar, bottom
  navigation and status sheet.
- Command palette and quick-switch row. Stop, palette start, quick switch and
  palette navigation were driven end to end against the running app.
- Dashboard, Day, Month, Query, Buckets, Goals, Tags, Settings, the entry,
  bucket, goal, tag and goal-override forms, the Start / Adjust / Split dialogs,
  landing, login, signup, the password-reset and email-verification screens, and
  the API documentation.
- Daylight mode on the dashboard, Day, Month and landing pages.
- At 390px: no page scrolls sideways, and every page has exactly one `h1`.
- `eslint .`, `nuxt typecheck` and `vitest run` pass.

Not finished, or not verified:

- **The Playwright suite (`e2e/`) was neither updated nor run**, as agreed. Its
  navigation and selectors no longer match, and the axe scan has not been run
  against this design. Contrast was computed for the token pairs above only.
- **`THIRD_PARTY_NOTICES.md` needs the Recursive notice** (SIL OFL 1.1,
  "Copyright 2019 The Recursive Project Authors") before this could ship; that
  file was outside what this exploration was allowed to touch. `CLAUDE.md` still
  describes the emerald brand colour and the old sidebar for the same reason.
- Daylight mode on the catalog pages, forms, settings, query and auth screens
  inherits the tokens but was not reviewed screen by screen.
- The month grid was checked with the default Day Completion style ("Dot before
  the number"). The other ten styles are wired through but were not looked at.
- Google and Apple sign-in buttons are untouched brand artwork, and this
  instance has neither configured, so they were not seen inside the new panels.
- The charts (goal completion line, query donut and bar) keep their own layout
  and the app's red-to-cyan completion gradient; only their font, tooltip and
  axis colours follow the theme.
- The font ships whole (about 305 KB for the Latin file with all five axes). A
  production pass would subset it to the `MONO` and `wght` axes.
- Widget titles come from the shared catalog and keep its Title Case.
- Reordering dashboard widgets is still mouse-only, as before.
- Adding the font re-resolved `"vue": "latest"`, so `pnpm-lock.yaml` moved.

## Screenshots

Desktop shots are 1440×900 unless noted; phone shots are 390×844 at 2×. The data
is the seeded account, with a timer running since 08:12.

| File | What it shows |
|---|---|
| `01-landing.png` | Landing page: the headline beside a static mock of the instrument and two gauges |
| `02-login.png` | Login as a small centred panel |
| `03-dashboard.png` | Dashboard: status panel, quick-switch row, instrument cards |
| `04-dashboard-light.png` | The same in daylight mode |
| `05-command-palette.png` | ⌘K with "Switch to", "Go to" and "Create" |
| `06-day.png` | Day: activity by hour, goal gauges, dial, composition bar, log table |
| `07-month.png` | Month: heat grid, bucket totals, hourly heatmap (1440×1340) |
| `08-buckets.png` | Buckets table with the deleted-buckets section open |
| `09-goals.png` | Goals table |
| `10-entry-form.png` | Entry form: the shared form layout with Delete set apart |
| `11-settings.png` | Settings |
| `12-mobile-dashboard.png` | Phone: top status bar, quick switch, log, bottom navigation |
| `13-mobile-day.png` | Phone: Day page |
| `14-mobile-status-sheet.png` | Phone: the Status sheet with the instrument and gauges |
| `15-query-results.png` | Query with results, breakdown and entries (1440×1340) |
| `16-timer-idle.png` | The idle instrument, "No timer running", after Stop |
| `17-day-light.png` | Day in daylight mode |
| `18-goal-form.png` | Goal form (1440×1340) |

`shoot.mjs` in this folder retakes them from a dev server on port 3110; its
header lists the options.
