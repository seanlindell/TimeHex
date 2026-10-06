# Tiles — tap to track

Design C of three experimental redesigns of the TimeHex web app. Branch `ui-design-tiles`.

## The concept

TimeHex as a tactile, colour-forward habit app in which the bucket is the primary object. Home is a grid of big tiles, each painted in its bucket's own colour. Tapping a tile starts the timer there; tapping another switches. The running tile is the one raised, living thing on the screen: it spans two columns and two rows, carries the only shadow in the app, and has the clock inside it as the largest type on the page. Everything else is flat, rounded and quiet, so the colour that is on screen is always the user's own data.

It is mobile-first. On a phone everything sits within a thumb's reach: a bottom tab bar with a round Timer button in its centre, and a bottom sheet for starting a timer with a description and tags. The desktop is the same design with room to breathe: a slim rail of round icon buttons instead of the tab bar, and the same sheet rising from the bottom. One rule runs through all of it: whatever is painted in a colour is lettered in black or white by its luminance, whether the colour is a user's bucket or the app's own green.

## Tokens

All of these live in `app/assets/css/main.css` (the scales and the semantic variables) and `app/app.config.ts` (how Nuxt UI's components use them).

| Token | Light | Dark | Used for |
|---|---|---|---|
| Paper | `#F1F6F3` | `#0F1A16` | The page background; the fill of inputs set on a surface |
| Surface | `#FFFFFF` | `#16241F` | Cards, the rail and tab bar, dialogs, the sheet, popovers |
| Line | `#D9E5DF` | `#24362F` | The 1px border where a surface meets the paper |
| Ink | `#0F2E24` | `#EAF3EE` | Body and heading text |
| Muted | `#5F7A70` | `#93ABA0` | Secondary text |
| Brand (paint) | `#13A06E` | `#3FD69A` | Solid buttons, the Timer button, the brand mark, the completion ring, the calendar tint |
| Brand (text) | `#0E7350` | `#3FD69A` | Links, outline buttons, active navigation, checked controls |
| Rose (paint) | `#E85D75` | `#FF7A90` | Stop, and the confirm button of a destructive dialog |
| Rose (text) | `#AD2F47` | `#FF7A90` | Destructive outline buttons, error text |
| Ink on paint | `#0A110E` | `#0A110E` | The lettering on brand and rose paint |

**Type.** Rubik Variable for everything, bundled from `@fontsource-variable/rubik` so a self-hosted instance never reaches a font CDN. Weights 400, 500 and 600 across the app (700 survives only in the API documentation's method badges). The scale: the running clock 48 / 60 / 72px (phone / tablet / wide), the month heading 36 / 60px, page titles 24 / 30px, section headings 18px, body 16px, secondary 14px, captions 12 and 11px. Every clock and duration uses tabular figures (`tabular` utility); Rubik has a real `tnum` feature, checked in the browser.

**Radius.** Two only: `9999px` pills for buttons, inputs, chips, tabs and entry rows, and `20px` (`rounded-tile`, and Nuxt UI's `rounded-lg` through `--ui-radius`) for tiles and surfaces.

**Shadow.** One: `shadow-tile`, a soft downward shadow under the running tile (and under the running tile in the landing page's mock). Dialogs, popovers, tooltips, toasts and the sheet have none; they meet the page with the 1px line and a scrim.

### Where the brief's tokens were refined

- **White text on the brand green or the rose does not pass.** White on `#13A06E` is about 3.3:1 and on `#E85D75` about 3.4:1. So solid buttons keep the brief's exact colours and are lettered in dark ink (5.6:1), and anything that uses those colours as *text* on paper uses a deeper shade (the "text" rows above). In dark mode the brief's brand and rose work for both.
- **Text on a user's colour is true black or white, not the app's ink.** `app/utils/contrastColor.ts` picks by WCAG relative luminance. Black and white tie at 4.58:1, so the winner always clears 4.5:1 for any colour; a softened black gives that guarantee away near the threshold.

## Behaviour changes

Nothing in `server/`, `shared/` or the API changed. Every call and data shape is as it was.

- **`/dashboard` is now Home**, the tile grid. The widget board moved to a new page, **`/insights`**, and keeps its storage (`/api/dashboard/widgets`) and every widget.
- **Tapping a tile starts the timer** in that bucket through the existing `POST /api/flow/new`, with no description and no tags. Tapping another tile switches (the server banks the running timer as an entry first, as it always did for a switch).
- **The running tile** shows the live clock, the description and tags, a Stop button, and Adjust and Split buttons that open the existing dialogs (`flow/replace`, `flow/split`). There is no separate Switch control on the tile: another tile, or the sheet, is the switch.
- **The timer start sheet** is a bottom drawer on every screen size, replacing the Start/Switch modal. It opens from ⌘S, from the "Start/Switch with details" button on Home, and from the Timer button in the phone's tab bar. Tags are chips rather than a multi-select. With a keyboard the filter is focused on open and Enter starts the bucket when exactly one matches; on a touch screen nothing is focused, so the on-screen keyboard stays down.
- **Navigation.** The sidebar and the sticky header are gone. Desktop has a 72px rail: Home, Today, Month, Insights, Library (a popover with Buckets, Goals, Tags, Entry Query), and at its foot the running timer's chip, the colour mode and the account menu. A phone has a bottom tab bar with the Timer button in its centre; its Library popover also holds Settings, the colour mode and Log out. Each page opens with its title and at most one action.
- **Today** (`/day/:date`) shows the day's composition as a ring of rounded segments with the day percentage inside it, the goals as jars, and entries as pills. It gained an "Add entry" action; the goal override link moved into the Goals surface.
- **Month**: the bucket summaries and the calendar are always shown (they were collapsibles). Every day cell is tinted by its completion in the brand green; the account's Day Completion style still decides how the number is drawn, and its "Tinted day" styles still use the completion gradient. The heatmap stays collapsible and closed by default.
- **Catalog pages** are grids of small tiles ending in a dashed "New" tile. Deleted buckets sit under a collapsible with Restore and Delete.
- **Forms** share one layout (label above, pill inputs, about 36rem wide, actions at the bottom, Delete apart). Bucket, goal and tag forms show a live preview tile, and a new one opens on a random colour instead of none. Tags are picked as chips in the entry form and the Adjust dialog. The goal form now shows Delete only for an existing goal.
- **Confirm dialogs** read "Cancel" and a named action ("Delete", "Restore") instead of "Yes" and "No".
- **Settings**: the colour mode is a Light / Dark / System control rather than a toggle.
- **Auth screens**: the page's one `h1` is the card's title ("Welcome back"), not the wordmark.
- **Icons**: `icon.cssLayer` is set in `nuxt.config.ts`. Without it the icon rule is unlayered and beats every Tailwind `size-*` utility, so icons could only be sized by font size.
- **Removed components**, all superseded: `MainHeader`, `MainSidebar`, `BucketBlock`, `CompactBucketBlock`, `BucketSelector`, `EntryBlock`, `FlowStartModal`, `GoalStatusBlock`, `InputLabel`, `ProgressCircle`, `CategoryDistribution`.

## What is finished

- Tokens, type, both colour modes, and the Nuxt UI theme.
- The shell at desktop and phone widths.
- Every page in the app: landing, login, signup, forgot / sent / reset password, verify email, Home, Today, Month, Insights, Buckets, Goals, Tags, Entry Query, the entry, bucket, goal, tag and goal override forms, Settings, and the API documentation.
- Checked while building, against a seeded database:
  - `eslint .`, `nuxt typecheck` and `vitest run` pass.
  - A script loaded 25 routes at 1440px and at 390px: each has exactly one `h1`, no console or page error, no failed request, and no sideways overflow.
  - A second script drove the behaviour in a real browser: Stop, tap to start, tap to switch, ⌘S with the filter and Enter starting a timer with a description and tags, Adjust saving, Split opening and closing on Escape.

## What is not finished

- **The Playwright suite in `e2e/` was not run or updated.** It will fail: the navigation, several labels and the start flow changed. That was accepted for this experiment.
- **No axe scan was run against this design.** One `h1` per page, labelled icon buttons, labelled fields, focus outlines and reduced-motion handling were kept by construction, and the contrast of the app's own colours was computed by hand, but none of that is the same as the accessibility spec passing. A keyboard walk of every dialog and a screen reader pass were not done.
- **An unselected tag chip** shows its colour only as an outline, which for a pale tag colour can fall under 3:1 against the surface. The code is still readable in ink.
- **A phone shows no running timer away from Home**, apart from the Timer button's icon changing. The desktop rail has the chip.
- **The Home grid's last row** depends on the number of buckets: with some counts the "New bucket" tile sits alone on a row.
- **The month calendar on a phone** is still a two-column list of every day, as before, only shorter for empty days. A true seven-column mini calendar was not designed.
- **Entry Query and the API documentation** were restyled to the tokens rather than redesigned.
- **Widget drag-and-drop** on Insights is unchanged and was only checked by eye, not by dragging.
- **The Google and Apple buttons** were only given the pill radius; they could not be seen, because the test instance has neither provider configured.
- `pnpm-lock.yaml` changed more than the one new package warrants: adding it re-resolved `"vue": "latest"`.

## Screenshots

Taken from the dev server against a seeded account with a timer running. Desktop is 1440px wide; the two phone shots are 390×844 at 2x.

| File | Screen |
|---|---|
| `01-landing.png` | Landing page: the headline beside a static mock of the tile grid |
| `02-login.png` | Login |
| `03-home.png` | Home, light: the running tile, the bucket tiles, and today's ring, jars and totals |
| `04-home-dark.png` | Home, dark |
| `05-start-sheet.png` | The timer start sheet over Home |
| `06-today.png` | Today: composition ring, goal jars, entry pills |
| `07-month.png` | Month: bucket pills and the tinted calendar |
| `08-insights.png` | Insights: the widget board, with six widgets added |
| `09-buckets.png` | Buckets |
| `10-goals.png` | Goals |
| `11-entry-form.png` | Editing an entry |
| `12-settings.png` | Settings |
| `13-mobile-home.png` | Home on a phone |
| `14-mobile-today.png` | Today on a phone |
