# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

```bash
pnpm dev              # Start dev server (http://localhost:3000)
pnpm ssl-dev          # Dev server with HTTPS (required for Safari cookie support)
pnpm build            # Production build
pnpm lint             # ESLint check
pnpm lint:fix         # ESLint auto-fix
pnpm typecheck        # Type-check the whole app (nuxt typecheck / vue-tsc)
pnpm test             # Run the Vitest suite once
pnpm test:watch       # Run Vitest in watch mode
pnpm prettier . --write  # Format all files

pnpm db:generate          # Generate a migration file from schema changes
pnpm db:generate --custom # Generate an empty SQL migration for data backfills
pnpm db:migrate           # Manually apply pending migrations (rarely needed; the server applies them on boot)
```

The checks are `pnpm lint`, `pnpm typecheck`, and `pnpm test` (a Vitest suite covering the service layer, under `test/`) — CI runs all three (`.github/workflows/ci.yml`), so run them before considering a change done. When you change a service, update or add its `test/services/*.test.ts` spec.

## Architecture

This is a **Nuxt 4 full-stack monorepo** — one app serving both the Vue 3 frontend and the H3/Nitro backend API.

### Server: repository / service / DI layering — follow this for all new work

**The server side uses a layered, dependency-injected architecture. Match it for every change: a new endpoint or any new database access MUST go through these layers. Do not call `db`/Drizzle from an endpoint, and do not put business logic in endpoints.**

The flow is **endpoint → service → repository → db**:

- **Repositories** (`app/utils/server/repositories/`) — the *only* place that touches Drizzle. Each method is a single, focused query and runs against `getDb()` (from `shared/db`), **not** the bare `db` export. `getDb()` returns the active transaction when one is open (see Transactions below) and the connection pool otherwise, so the same method works inside or outside a transaction. Interfaces live in `repositories/interfaces/I*Repository.ts`; their row models (one per table, snake_case fields) live in `shared/types/repository/`.
- **Services** (`app/utils/server/services/`) — all business logic. They depend on repositories (and occasionally other services), perform ownership/validation checks, and map repository rows to service/view models. Interfaces live in `services/interfaces/I*Service.ts`. If a service gets busy, split it into a sub-service.
- **DI container** (`shared/injection/container.ts`) — an awilix container registering every repository and service as a singleton (constructor injection by parameter name). `server/plugins/01.container.ts` attaches it to each request; endpoints resolve from it via `event.context.container.resolve("xxxService")`. **Register any new repository or service here.**
- **Transactions** — when a service method performs **multiple dependent writes**, wrap them in a single transaction so they commit or roll back together. Inject `transactionManager` (`ITransactionManager`) and call `await this.transactionManager.run(async () => { ...writes... })`; every repository call inside the callback automatically uses the transaction via `getDb()`, so repository methods need no `tx` parameter. Keep validation/ownership reads *before* `run()` (fail fast, no transaction overhead) and derived cache refreshes (e.g. `dayRecordService.getDayRecord`) *after* it. `run()` returns its callback's value and reuses an already-open transaction rather than nesting. `TransactionManager` (`app/utils/server/TransactionManager.ts`) is the one place besides `getDb()` that touches Drizzle's transaction machinery, so services never import `db` directly.
- **Models:**
  - `shared/types/repository/` — DB row shapes (snake_case), returned by repositories.
  - `shared/types/service/` — service models with **PascalCase** members (e.g. `Id`, `TimeBucketId`); one per table, mirroring the row model. The capitalization distinguishes them from repository models.
  - `shared/types/view/` — view models for frontend-facing shapes that synthesize multiple tables (e.g. `EditGoalView`, `CurrentFlowView`, `EntryView`), plus `ActionResult<T>` (the one model with an interface + class implementation).

**Endpoint conventions** (`server/api/`, file-based Nitro routing):
- Keep endpoints thin: authorize → resolve a service → return its result. A little input parsing/validation is fine; no business logic, no `db`, no repository objects or repository models.
- Every endpoint authorizes via `authorizeRequest()` (`app/utils/authorizeRequest.ts`), which accepts an `Authorization` header (API key) or falls back to the Nuxt session (`requireUserSession()`). A few account endpoints use `requireUserSession()` directly.
- **GET** endpoints return the appropriate service/view model directly.
- **POST** endpoints return an `ActionResult<T>`: `Success` = whether the action happened, `Message` = developer-facing feedback, `ResponseObject` = any data the frontend needs for conditional logic.
- Request-scoped concerns **stay in the endpoint** (they are Nitro auto-imports not available inside `app/utils/server`): sessions (`setUserSession`/`requireUserSession`/`clearUserSession`), `verifyTurnstileToken`, OAuth (`defineOAuthGoogleEventHandler`/`sendRedirect`), and password crypto (`hashPassword`/`verifyPassword`). Pass already-hashed values into services.

**Frontend conventions** (`app/`): the frontend uses `$fetch()`/`useFetch()` to call `/api/*`. Give every call an explicit return type (`useFetch<Tag[]>(...)`, `$fetch<IActionResult<null>>(...)`) and consume the PascalCase service/view-model fields.

When adding a feature, work bottom-up: add the repository method(s) → the service method (logic + model mapping) → register anything new in the container → call the service from a thin endpoint → type the frontend call. Use an existing slice (e.g. `TagService`/`TagRepository`, `BucketService`, `EntryService`) as a template.

**Keep the public API docs in sync.** `app/pages/apidocumentation.vue` documents the public API (endpoints, request bodies, and response shapes). Whenever a change alters the shape of the API — adding/removing an endpoint, or changing a request or response shape — update that page (and bump its "Last updated" date) in the same change. The `auth`, `email`, `test`, `utilities`, and `user` domains are intentionally undocumented and should stay omitted; changes to those routes don't require a docs update.

> Note: a few complex reporting reads (`record/*`, `composite/day`, `composite/percentage`, `watch/percentages`) intentionally still return their existing data shapes (`dayRecordType`, `dataTimeEntryType`, `dataGoalStatusType`, etc. in `shared/types/`) rather than PascalCase view models, to avoid churning the calendar/day-view component pipelines. New reads should prefer service/view models.

### Directory Layout

- `app/` — Vue 3 frontend (pages, components, layouts, middleware, `app/utils/`) **and** the server-side repository/service layer under `app/utils/server/`
- `server/api/` — backend REST endpoints (thin controllers that resolve services)
- `server/plugins/` — Nitro boot plugins (`00.migrate.ts` runs migrations, `01.container.ts` attaches the DI container)
- `shared/` — code shared between frontend and backend:
  - `shared/db/schema.ts` — Drizzle ORM schema (single source of truth for DB)
  - `shared/injection/container.ts` — awilix DI container
  - `shared/types/{repository,service,view}/` — the model layers described above
- `drizzle/` — generated SQL migration files (committed to the repo, applied at server boot)

### Database

PostgreSQL + Drizzle ORM. Connection via `DATABASE_URL` env var. Schema defined in `shared/db/schema.ts` is the source of truth.

**Migration workflow:**
1. Edit `shared/db/schema.ts`.
2. Run `pnpm db:generate` to produce a SQL migration file in `drizzle/`.
3. Commit the generated `drizzle/*.sql` and `drizzle/meta/*` files alongside the schema change.
4. Restart the dev server — `server/plugins/00.migrate.ts` calls Drizzle's `migrate()` on Nitro boot, which applies any pending migrations. The same plugin runs on prod boot, so deploys apply migrations automatically.

**Data-only migrations** (e.g. backfilling a column): run `pnpm db:generate --custom --name <description>` to create an empty SQL file in `drizzle/`. Write the DML inside it; it will be applied by the same plugin on next boot.

**Bootstrapping an empty database:** `0000_baseline.sql` creates the schema as it stood when the migration system was introduced, `0010_seed_time_zones.sql` seeds the `time_zones` reference table (`settings.timezone_id` is a foreign key into it, so signup fails without it), and `0011_unique_timezone_name.sql` makes zone names unique. Add any newly-published IANA zone to the end of the seed list, so existing ids don't shift. Existing deployments already have both migrations recorded, and drizzle only applies migrations newer than the latest recorded `created_at`, so they never re-run there; both are written to be no-ops anyway. Don't edit `0000_baseline.sql` to reflect later schema changes — migrations 0001 and up apply on top of it, and a fresh database replays the whole chain.

When you add a table, also add its repository row model (`shared/types/repository/`) and, where it's surfaced, its service model (`shared/types/service/`).

Key domain concepts:
- **Buckets** (`time_buckets`) — categories for time entries; support soft-delete
- **Entries** (`time_entries`) — individual logged time blocks with optional tags
- **Flows** (`time_flows`) — the currently active/running time session
- **Goals** (`time_goals`) — targets with associated buckets, time ranges, and periods
- **Day Records** (`day_records`) — daily summaries with cached goal percentages
- **Settings** — per-user timezone and entry-split behavior

### Key Enums

- `goal_time_type`: `all_days`, `monday`–`sunday`, `weekdays`, `weekends`
- `entry_split_type`: `end_time`, `start_time`, `split_time` (how entries crossing midnight are handled)
- `percentage_calculation_type`: `weight_per_goal`, `weight_per_minute`

### Auth

Dual auth: session-based (nuxt-auth-utils) for the browser app, API-key-based for programmatic access. Google OAuth is also supported. Email verification and password reset use token tables. Account/auth DB logic lives in `UserService`; email-token flows in `EmailService`; the session/turnstile/OAuth handling itself stays in the endpoints (see the endpoint conventions above).

### Pull request review gate

Before handing a pull request to the user for review, get an independent review of the complete PR diff **from a model built by the other vendor**. A model reviewing its own work shares the blind spots that produced it, so the reviewer always comes from across the aisle:

- **Anthropic models** (Claude Code, Claude Opus/Sonnet/Haiku) request the review from **OpenAI's Codex** — `codex review --base main`. The binary is usually at `/Applications/ChatGPT.app/Contents/Resources/codex` rather than on `PATH`, and a run takes roughly 5–15 minutes.
- **OpenAI models** (Codex, GPT) request the review from **Claude Opus 5**, or the newest available Opus model if that exact version is unavailable.

Whoever reviews, verify every finding against the code before acting on it — a review comment is a hypothesis about the code, not a fact about it. Address every well-supported finding, rerun `pnpm lint`, `pnpm typecheck`, and `pnpm test`, and update the PR before declaring it ready. If a finding should not be implemented because it misreads the code, conflicts with project requirements, or introduces a worse tradeoff, stop and explain the disagreement to the user for a decision rather than dropping it silently. Record the review outcome — which model reviewed, and the disposition of each finding — in the PR description or a PR comment so the gate is auditable.

### Environment Variables

Only `DATABASE_URL` and `NUXT_SESSION_PASSWORD` are required. Every integration
below is optional and degrades when unset rather than erroring — see *Optional
integrations* after the table.

| Variable | Purpose |
|---|---|
| `DATABASE_URL` | PostgreSQL connection string (required) |
| `NUXT_SESSION_PASSWORD` | Session encryption key (required) |
| `RESEND_API_KEY` | Transactional email |
| `SIGNUPS_ENABLED` | Set to `"true"` to allow self-serve signups; any other value (or unset) disables them |
| `INVITATION_CODE` | Signup invitation code (invitation gating is currently commented out) |
| `NUXT_PUBLIC_TURNSTILE_SITE_KEY` / `NUXT_TURNSTILE_SECRET_KEY` | Cloudflare CAPTCHA |
| `NUXT_OAUTH_GOOGLE_CLIENT_ID` / `NUXT_OAUTH_GOOGLE_CLIENT_SECRET` | Google OAuth |
| `APPLE_CLIENT_IDS` | Comma-separated audiences accepted for Sign in with Apple identity tokens posted by native clients (the iOS bundle ID, e.g. `net.timehex.app`) |
| `NUXT_OAUTH_APPLE_TEAM_ID` / `NUXT_OAUTH_APPLE_KEY_ID` / `NUXT_OAUTH_APPLE_PRIVATE_KEY` / `NUXT_OAUTH_APPLE_CLIENT_ID` / `NUXT_OAUTH_APPLE_REDIRECT_URL` | Web Sign in with Apple (nuxt-auth-utils): Services ID as client ID, `.p8` key contents, and the absolute `https://…/api/auth/appleweb` redirect URL |

### Optional integrations

`server/utils/integrations.ts` is the single place that decides whether an
optional integration is configured (`isEmailDeliveryConfigured`,
`isGoogleOAuthConfigured`, `isAppleWebOAuthConfigured`, `isTurnstileConfigured`,
plus `verifyTurnstileIfConfigured`). It lives in `server/utils` so Nitro
auto-imports it and none of it reaches the browser. Use those helpers instead of
reading the environment variables directly, and extend them when a new optional
integration is added.

- **Email (`RESEND_API_KEY`)** — endpoints check `isEmailDeliveryConfigured()`
  and return an `ActionResult` explaining that email isn't configured; the two
  mail services also guard internally, because Resend's constructor throws
  without a key. Signup still succeeds, leaving the account unverified.
- **Turnstile** — treated as configured only when *both* keys are present.
  Endpoints call `verifyTurnstileIfConfigured()`, which passes when it isn't,
  so the forms stay submittable. Turnstile is an advisory filter; the rate
  limits are the boundary.
- **Google / Apple** — `GET /api/auth/providers` (public, `AuthProvidersView`)
  reports which integrations this instance has, and the frontend's
  `useAuthProviders()` hides the buttons and email-driven controls accordingly.
  Unlink buttons stay visible for already-linked accounts.
