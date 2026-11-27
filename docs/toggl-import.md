# Importing Toggl history

Open **Settings → Import from Toggl**, upload a **Toggl Track Detailed report CSV**, select its date format, map projects/tags, review the preview and confirm. Export only your own history: workspace exports containing several people are not filtered. Rows with different users/emails remain distinct and all are imported into the signed-in account. Nothing is written during upload or preview. Any invalid row blocks the entire commit; up to 50 row errors are displayed with CSV record numbers (embedded newlines do not increase the record number).

## Supported CSV variants

- UTF-8, optional BOM, comma-delimited columns in any order; CRLF/LF/CR record endings; RFC 4180 quotes including escaped quotes, commas and newlines inside fields. Semicolon-delimited **files** are not supported; semicolons inside the Tags field are supported.
- Required headers: `Start date`, `Start time`, `End date`, `End time`. Headers ignore case and surrounding whitespace. Missing optional columns are treated as empty. Duplicate headers, malformed quotes and mismatched column counts are rejected. Blank records are ignored.
- Optional Project and Client determine bucket mappings. Empty projects are shown as `(none)` and still require a bucket. Client grouping uses a tuple key, so names containing `/` do not collide.
- Dates: explicit `yyyy-MM-dd`, `MM/dd/yyyy`, `dd/MM/yyyy`, `dd.MM.yyyy`, or `yyyy/MM/dd`. No guessing ambiguous dates. Clocks: 24-hour `H:mm[:ss]` or 12-hour `h:mm[:ss] AM/PM` (English AM/PM, case insensitive). Other localized date/month/period names and timezone-offset columns are not supported.
- Tags split on both commas and semicolons, trim whitespace, and deduplicate. Tag names containing those characters cannot be represented unambiguously by Toggl's combined Tags field; edit them before importing. At most 100 tags per row and 2,000 distinct project/tag mappings per file.
- Description preserves whitespace/newlines; over 255 Unicode code points is rejected, never truncated. Start/end times are authoritative; Duration, Billable and Amount are ignored. User, Email and Task contribute only to duplicate identity, not entry fields.
- Local times use the account's **currently configured timezone**, not browser or server time, and not historical timezone changes. DST gaps are rejected. Repeated DST times are rejected by default; explicitly choose the earlier or later occurrence for the whole file and review the offsets in the preview. For mixed overlap occurrences, split the source into separate files. Entries follow the same limits as any other entry (`shared/utils/entryBounds.ts`): they start in 2000 or later, last at most 31 days and end at most 7 days from now. A row outside them blocks the import like any other invalid row.
- Cross-midnight intervals remain whole, exactly like normal manual entry creation. Existing reports apply `entry_split_type` (`start_time`, `end_time`, `split_time`) when assigning time to days; the importer never moves or splits the underlying timestamps.
- File limit: 16 MiB UTF-8 and 100,000 records; request limit: 32 MiB actual JSON bytes, including chunked requests. Larger histories can be exported in date ranges. Inserts, receipt lookups and tag links use batches of at most 1,000 rows. Import requests (previews and commits combined) share 60 requests per account per hour.

## Duplicate protection and consistency

Duplicate-only sources need no new catalog code because they create nothing. Existing bucket mappings include soft-deleted buckets, labelled as deleted.

Each source row gets SHA-256 over a versioned canonical tuple: source, User, Email, Client, Project, Task, original Description, canonical local start/end dates/times with their repeated-hour occurrence (earlier/later, when ambiguous), and sorted unique tag names. Identity ignores CSV column order, date notation, mapping choices and grouping. For ordinary times, keeping local rather than UTC timestamps keeps identity stable after timezone-setting changes. Repeated-hour entries include their selected occurrence so both real intervals can be imported in separate files. Keep the same timezone for retrying those files: changing to a timezone where those wall times are no longer ambiguous changes their identity. Changing the source metadata changes identity; a new export with omitted User/Email/Task fields may therefore not match old receipts. It is a conservative source identity, not a detector for existing manually entered TimeHex entries.

A unique `(user_id, fingerprint)` receipt survives edits/deletions of imported entries and cascades on account deletion. Exact duplicate source rows count once, even if they were legitimate identical Toggl records: this CSV format has no stable entry ID. The preview explicitly shows skipped counts. There is no force-reimport button; a deleted imported entry must be restored manually. These choices protect repeated uploads and overlapping date ranges, unlike a file hash that only catches exact file retries.

Preview reads a read-only repeatable snapshot. Confirmation recomputes a digest of source, options, mappings, user and settings, rejecting stale previews. The digest is a stale-input check, not a security token: normal authorization/ownership checks are always enforced. The commit runs under the account's day-cache lock (`DayCacheService.mutate`), which serializes it with every other scoring write and with day-cache reads, and rechecks receipts and mappings under it. Entries, catalog creations, tag links, receipts and cache invalidation commit or roll back together via `ITransactionManager`. Two concurrent confirmations cannot claim the same row. An all-duplicate retry creates no catalogs.

In the same transaction, the cached days the imported intervals touch are cleared, by the account's time zone history. They are recalculated when next read. Because day-cache reads wait for the same lock, no other tab can cache a day computed without the imported entries.

## Internal API and extension point

`POST /api/user/import/toggl/preview` and `/commit` are internal account-migration endpoints under the already-undocumented `/api/user/` prefix. This keeps the experimental, UI-oriented source/mapping contract out of the supported public API until more import adapters exist. Both authorize through the standard session/API-key gate (read-only keys cannot POST), enforce request bounds and rate limits, return `ActionResult`, and send no-store responses. See `ImportInput`, `ImportPreview` and `ImportResult` for the typed contract.

The adapter (`imports/toggl.ts`) handles parse → normalize, producing `ImportEntry` records. The source-neutral mapping planner (`imports/planner.ts`) validates complete mappings and catalog identities. `ImportService` handles preview and transactional bulk commit through `IImportRepository`. Another adapter (TimeHex JSON, Clockify, Harvest) can produce the same normalized entries with its own versioned fingerprint namespace; only Toggl is implemented here. Source payloads are not stored, only fingerprints and normal TimeHex entries/catalog rows.

## Decisions taken

- Times are read in the account's current time zone, as #139 asks; the preview shows it before confirming.
- A repeated-hour row's chosen occurrence is part of its fingerprint, so re-importing a file with the other choice adds those rows again.
- A row outside the entry limits blocks the import rather than being skipped.
- Fingerprints are kept until the account is deleted, and the privacy policy says so.
