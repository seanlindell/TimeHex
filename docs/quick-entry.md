# Quick entry

Open Quick entry in the header, or press ⌘K (macOS) / Ctrl+K (other platforms)
from any signed-in page. The shortcut leaves focused inputs and editors alone.
Type a command, read its preview, then press Enter or Execute. Escape closes the
dialog and returns focus. Arrow keys select suggestions; Tab or Enter inserts
the selected suggestion, and a subsequent Enter executes it.

## Grammar

```text
stop
[start] BUCKET [#TAG ...] [description]
switch BUCKET [#TAG ...] [description]
[start | switch] BUCKET DURATION ago [#TAG ...] [description]
[log] BUCKET DURATION [DAY [at | from] TIME] [#TAG ...] [description]
[log] BUCKET DURATION [at | from] TIME [#TAG ...] [description]
[log] BUCKET [DAY] TIME-TIME [#TAG ...] [description]
go PAGE
PAGE
```

- Bucket codes and full names, and tag codes and single-word names after `#`,
  match case-insensitively. Quote a multi-word bucket name, in double quotes or,
  when it holds a double quote, single quotes. A quoted word is never part of an
  unquoted multi-word name. A tag whose code another tag shares is previewed with
  its name. Unquoted full names
  also work when their prefixes are unambiguous. Deleted buckets are ignored.
- Duplicate codes/names are errors: use a unique full name or rename the item.
  Unknown codes suggest nearby bucket codes. Multiple bucket codes are rejected.
- Durations: `2h`, `90m`, `1h30m`, `1.5h`, `.5h`, `1:30` (hours:minutes).
  These are positive elapsed durations, even across a DST transition. A logged
  entry is at most 31 days long and starts in 2000 or later, and a description
  is at most 255 characters.
- Clock times: `9`, `9am`, `9:30`, `15:30`, `3pm`, `noon`. Unqualified clocks
  are 24-hour. `1:30` alone is a duration; use a range or duration+anchor for clocks.
- Days: `today`, `yesterday`, `mon`–`sun` (or full weekday names), `YYYY-MM-DD`.
  A weekday always means the most recent such day **excluding today**. Days are
  counted on the calendar; a date the zone skipped altogether is rejected.
- Duration alone ends now. A day requires a start clock; with a clock, the
  duration starts at that clock. A clock without a day uses today.
- Ranges allow `9am-10am` or `9am - 10am`; a dash after a duration (`2h - review`)
  starts the description. If the end clock precedes the start,
  the end is on the following calendar day; the preview explicitly says so.
  Equal clocks are rejected. Every completed entry must end at or before now.
- Everything uses the saved account timezone, never a device fallback. Skipped
  clocks and repeated clocks at DST transitions are rejected with an explanation.
- A bare bucket starts a timer, or switches if one is running. `start` does the
  same. `switch` and `ago` require a running timer. `10m ago` splits that timer
  at now minus ten minutes, which must be after its start; switching now needs a
  timer that started before this second.
- `stop` needs a running timer, and its preview says when that timer started.
- The preview is built from the timer as Quick entry loaded it, and the server
  checks that timer's start time. If the timer is started, stopped, switched or
  given a new start in another tab or on another device before you press Enter,
  the server refuses the start, switch or stop, and Quick entry reloads the timer
  and says so: check the new preview and press Enter again. An edit there that
  keeps the start time, such as a new bucket or description, is not refused: the
  stop or switch saves the timer as it now stands. A timer replaced by another
  that starts in the very same second is not detected.
- `#TAG`s apply to the new entry/timer, replacing tags when switching. The old
  timer's banked entry retains its original tags. Omitted tags on a command mean
  an empty set. (The existing split API still preserves tags if `newTags` is omitted.)
- Temporal tokens must precede description. Quote literal bucket codes, numbers,
  day/time words, or hashes in descriptions. Quotes and internal whitespace are
  retained verbatim in description text; only unquoted tag tokens are removed.
- Pages: dashboard/home, day/today/day summary, month/month report,
  query/entries/entry query, buckets, goals, tags, settings, api/API documentation.
  A bare page name yields to an exact bucket name; `go PAGE` forces navigation.

Examples:

```text
WRK 2h yesterday 3pm #FOC refactor auth
"Deep Work" 1h30m yesterday at 9am #focus demo note
MTG 10m ago
switch MTG #CALL
WRK yesterday 11pm-1am night work
WRK 30m fix "#123" and "MTG" labels
start WRK
stop
go month
goals
```

## Scope

This is a strict parser, not a general natural-language date interpreter.
Unsupported: tomorrow, relative calendar phrases ("last Friday", "two hours"),
localized grammar, offset/zone overrides, choosing an occurrence of a repeated
DST clock, multi-word tag names (use their codes), creating catalogs inline,
multiple commands at once, quoted escape sequences, editing/deleting existing
entries, and commands against an offline or unavailable account context.

There is no new `/api/quick` endpoint or CLI. The framework-free modules under
`shared/utils/quickEntry` return typed intents and previews. The web client sends
one request to the existing entry/create or flow/new, split, stop endpoints.
The existing services enforce ownership and transactional writes. The split API
has an additive optional `newTags` field, and flow/new, flow/split and flow/stop an optional
`expectedStartTime` (the running timer's `StartTime` the client decided from, or
`null` for none), both documented in the routes' OpenAPI metadata.
