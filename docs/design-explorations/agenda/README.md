# Agenda — today is a timeline

Design A of three experimental redesigns of the TimeHex web app. Branch `ui-design-agenda`. Frontend only: no endpoint, schema or data shape changed.

## Concept

TimeHex is reorganised around the day. The page you land on after logging in is today, drawn as a vertical 24-hour timeline: each entry is a block placed and sized by its start and end, painted in its bucket's colour, and the running timer is a block that grows toward a red line marking the current moment. Beside it sit the day's percentage as one large number, each goal as a progress rail, and a stacked bar of what the day was made of. The month is the same idea one level up: a calendar where every cell carries that day's percentage and a thin bar of its buckets. The timer itself moves out of the header into a dock pinned to the bottom of every page, like a music player's now-playing bar.

The chrome is deliberately quiet so the user's own data is the picture. There is one brand green, one red for "now", and every other colour on screen is a bucket, tag or goal colour the user chose. Surfaces are flat with a 1px line; the only shadow in the app is under the timer dock. Type does the hierarchy: Bricolage Grotesque for the things you read at a glance (the date, the running clock, percentages, page titles) and Figtree for everything else, with tabular numerals wherever numbers line up. Light mode is the primary design; dark mode has its own surface steps and a stronger block tint rather than an inversion.

## Tokens

All in `app/assets/css/main.css` (Tailwind 4 `@theme` plus Nuxt UI's `--ui-*` variables) and `app/app.config.ts`.

| Token | Light | Dark |
|---|---|---|
| Page background (`--ui-bg-muted`) | `#F7F8FA` | `#121417` |
| Surface (`--ui-bg`) | `#FFFFFF` | `#1A1D22` |
| Hover / raised (`--ui-bg-elevated`) | `#F1F3F6` | `#22262D` |
| Line (`--ui-border`) | `#E3E6EB` | `#2A2F37` |
| Ink (`--ui-text-highlighted`) | `#15181D` | `#ECEEF1` |
| Body text (`--ui-text`) | `#2A2F37` | `#D6DAE0` |
| Muted text (`--ui-text-muted`) | `#5B6472` | `#9AA3B0` |
| Brand (`--ui-primary`, palette `brand`) | `#0E7C5B` (brand-700) | `#3DD598` (brand-400) |
| "Now" line (`--color-now`) | `#E0533D` | `#E0533D` |
| "Now" label ink (`--now-ink`) | `#B93A26` | `#F0745F` |
| Timeline block tint (`--block-tint`) | 16% of the bucket colour | 26% |

| Token | Value |
|---|---|
| Display face (`--font-display`) | Bricolage Grotesque Variable, weight axis, bundled via `@fontsource-variable/bricolage-grotesque` |
| UI face (`--font-sans`) | Figtree Variable, bundled via `@fontsource-variable/figtree` |
| Type scale (`text-xs` to `text-4xl`) | 12 / 13 / 15 / 17 / 22 / 28 / 40 / 64 px |
| Control radius | 6px (`--ui-radius: 0.25rem`, so `rounded-md` is 6px) |
| Surface radius (`--radius-surface`, `.surface`) | 10px |
| Borders | 1px, `--ui-border` |
| Shadow | none, except the timer dock |
| Completion ramp (`completionColor`) | line grey to brand green, one hue |

Two things worth knowing if you extend this. The brand palette is declared in `@theme static`, because Nuxt UI reads it through its own aliases and Tailwind drops theme variables no utility class names. And Nuxt UI puts some classes (the modal's and the card's shadow and ring) in a variant rather than the slot, so `app.config.ts` overrides those as variants.

## Behaviour changes

Navigation and shell

- **Home is Today.** Login, signup, password reset, saving settings and the guest-route middleware all go to today's day page instead of `/dashboard`. A new `/today` route resolves the account's current day (it waits for the saved timezone) and redirects to `/day/<date>`.
- **No sidebar.** A top bar holds the wordmark, Today / Month / Insights, a Library menu (Buckets, Goals, Tags, Entry Query) and the account menu (name, Settings, light/dark, Log out). Below `md` the primary navigation is a bottom tab bar.
- **The timer is a dock** pinned to the bottom of every signed-in page (above the tab bar on a phone). Start, Stop, Switch, Adjust and Split are the same operations against the same endpoints. The "Current Flow" widget on Insights is now a read-out with Stop; the other controls live in the dock.
- **Keyboard shortcuts.** `meta+D` / `meta+B` / `meta+G` (which collide with browser shortcuts) became chords: `g t` Today, `g m` Month, `g i` Insights, `g b` Buckets, `g g` Goals. `meta+S` still opens the start dialog.

Today (`/day/[date]`)

- The entry list, the donut, the progress ring and the goal cards are replaced by the timeline, the big percentage, goal rails and the composition bar.
- The timeline scrolls inside its own panel and opens where the day is: at "now" on today, at the first entry on other days, at 7 AM on an empty day. A "Now" button re-centres it; other days get a "Today" button.
- Overlapping entries sit side by side. Clicking a block opens the entry form.
- The minimum-duration filter is gone from this page: every entry is drawn, short ones as slivers with their details in the hover title and accessible name. The filter remains on the Insights "Time Activity Today" widget.
- An invalid date in the URL redirects to Today rather than the dashboard.

Month

- Each calendar cell shows the percentage (in the account's Day Completion style, all eleven still work), the time tracked, a stacked bar of that day's buckets, and one chip per goal with a check or a cross. The chips replace the emoji lines.
- The bucket bar needs every entry in the visible range, which costs one extra request to the existing `/api/query/custom`. Which day an entry that crosses midnight belongs to follows the account's "entry day ownership" setting, mirroring the server's rule on the client.
- Order is now calendar, bucket table, hourly heatmap. A "This month" button appears when you have paged away. On a phone the grid becomes a single column of the month's own days.

Everywhere

- **Completion colour.** The red-to-cyan gradient is replaced by a single-hue ramp from the line grey to the brand green, in the calendar and in the Insights completion chart. A bad day is pale rather than red.
- **Durations** read `1h 20m` instead of `1:20:00`, except the running clock and the Entry Query total.
- **Catalog pages** are rows, not cards. Bucket rows show the month's total (existing `/api/bucket/totals`); goal rows show weight and today's range (existing `/api/composite/goals`). Deleted buckets are rows under a collapsible with their entry counts.
- **Forms** share one layout: label above field, 36rem column, Save and a new Cancel at the bottom, the destructive action below a rule of its own. The entry form shows the computed duration, and deleting an entry now refreshes the page data before going back.
- **Confirmation dialogs** say Cancel / Confirm instead of No / Yes.
- **Insights** is `/dashboard` renamed. Goal Progress is a number and a bar; Goals is the same rails as Today.
- **Wording.** Labels are sentence case throughout; Entry Query's sort and match options are reworded.
- **API documentation** is a public page, so it has its own slim header, and its section titles are real headings.

## What is finished and what is not

Finished and rendered in a browser at 1440px and 390px: landing, login, signup, forgot / sent / reset password, verify email, Today, a past day, Month (in all eleven Day Completion styles), Insights (with customise), Buckets (with deleted buckets), Goals, Tags, Entry Query, the entry / bucket / goal / tag / goal override forms, Settings and API documentation. Driven end to end: logging in and out, the top bar and Library menu, light/dark, opening an entry from the timeline and saving it, previous / next day, and the dock's start, stop, adjust and split. The other forms were rendered but not submitted; their submit code is unchanged. `eslint .`, `nuxt typecheck` and `vitest run` pass.

Not finished, or deliberately left:

- **The e2e suite is not updated and will fail**: navigation, labels and the confirm dialog's buttons all changed. The axe scan lives in that suite, so it has not been run against this design. In its place, WCAG contrast was computed for the token pairs used as text (muted, body, brand, the "now" label, button labels, both modes): the lowest is 4.88:1.
- **Goal rails do not include the running timer.** `/api/composite/day` reports banked entries only, so a goal's rail moves when the timer is stopped, while the composition bar and "tracked" total (computed in the page) already count it. Fixing it properly is a server change.
- **The timeline is read-only.** No dragging to create, move or resize an entry, and clicking empty time does nothing.
- **Daylight-saving days are untested.** The track's length follows the day's real length, but the hour labels assume 24 hours.
- **Dense overlaps** split the width evenly, so many simultaneous entries get narrow.
- **Per-day bucket bars are computed in the browser** from a month of entries. A per-day composition endpoint would be the right home for it.
- **Dark mode** was reviewed on Today and Month; the other pages use the same tokens but were not checked one by one.
- **Not exercised**: Google and Apple sign-in buttons (no provider configured, brand styling unchanged), and the email flows end to end (no email provider).
- **Widget titles** come from the shared catalog and keep their Title Case.
- `CLAUDE.md` still describes the old shell.

## Screenshots

Taken from the dev server with ninety days of seeded data and a timer running. Desktop shots are 1440px wide; mobile shots are 390x844 at 2x.

| File | Shows |
|---|---|
| `01-landing.png` | Landing page: headline, actions, static timeline mock |
| `02-login.png` | Login |
| `03-today.png` | Today, light: timeline with an overlap, the running block, the "now" line, goal rails, composition, dock |
| `04-today-dark.png` | Today, dark |
| `05-month.png` | Month: calendar with percentages, bucket bars and goal chips; bucket table below |
| `06-insights.png` | Insights board |
| `07-buckets.png` | Buckets as rows |
| `08-goals.png` | Goals as rows |
| `09-entry-form.png` | Entry form |
| `10-settings.png` | Settings |
| `11-mobile-today.png` | Today on a phone: goals strip, timeline, two-line dock, tab bar |
| `12-mobile-nav.png` | The Library menu opened from the tab bar |
| `13-day-past.png` | A full past day |
| `14-month-dark.png` | Month, dark |
| `15-goal-form.png` | Goal form, the longest form |
| `16-entry-query.png` | Entry Query with results |
| `17-switch-bucket.png` | The Switch dialog opened from the dock |
| `18-mobile-month.png` | Month on a phone |
