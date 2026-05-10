# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

```bash
pnpm dev              # Start dev server (http://localhost:3000)
pnpm ssl-dev          # Dev server with HTTPS (required for Safari cookie support)
pnpm build            # Production build
pnpm lint             # ESLint check
pnpm lint:fix         # ESLint auto-fix
pnpm prettier . --write  # Format all files

pnpm db:generate          # Generate a migration file from schema changes
pnpm db:generate --custom # Generate an empty SQL migration for data backfills
pnpm db:migrate           # Manually apply pending migrations (rarely needed; the server applies them on boot)
```

No test suite is configured.

## Architecture

This is a **Nuxt 4 full-stack monorepo** — one app serving both the Vue 3 frontend and the H3/Nitro backend API.

### Directory Layout

- `app/` — Vue 3 frontend: pages, components, layouts, middleware, utils
- `server/api/` — Backend REST endpoints (file-based routing via Nitro)
- `shared/` — Code shared between frontend and backend:
  - `shared/db/schema.ts` — Drizzle ORM schema (single source of truth for DB)
  - `shared/types/` — TypeScript interfaces used on both sides
- `drizzle/` — Generated SQL migration files (committed to the repo, applied at server boot)

### Data Flow

Frontend uses `$fetch()` to call server API routes under `/api/*`. All API routes call `authorizeRequest()` (in `server/utils/`) which checks either an `Authorization` header (API key) or falls back to the Nuxt session via `requireUserSession()`.

### Database

PostgreSQL + Drizzle ORM. Connection via `DATABASE_URL` env var. Schema defined in `shared/db/schema.ts` is the source of truth.

**Migration workflow:**
1. Edit `shared/db/schema.ts`.
2. Run `pnpm db:generate` to produce a SQL migration file in `drizzle/`.
3. Commit the generated `drizzle/*.sql` and `drizzle/meta/*` files alongside the schema change.
4. Restart the dev server — `server/plugins/00.migrate.ts` calls Drizzle's `migrate()` on Nitro boot, which applies any pending migrations. The same plugin runs on prod boot, so deploys apply migrations automatically.

**Data-only migrations** (e.g. backfilling a column): run `pnpm db:generate --custom --name <description>` to create an empty SQL file in `drizzle/`. Write the DML inside it; it will be applied by the same plugin on next boot.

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

Dual auth: session-based (nuxt-auth-utils) for the browser app, API-key-based for programmatic access. Google OAuth is also supported. Email verification and password reset use token tables.

### Environment Variables

| Variable | Purpose |
|---|---|
| `DATABASE_URL` | PostgreSQL connection string |
| `NUXT_SESSION_PASSWORD` | Session encryption key |
| `RESEND_API_KEY` | Transactional email |
| `INVITATION_CODE` | Required for signup |
| `NUXT_PUBLIC_TURNSTILE_SITE_KEY` / `NUXT_TURNSTILE_SECRET_KEY` | Cloudflare CAPTCHA |
| `NUXT_OAUTH_GOOGLE_CLIENT_ID` / `NUXT_OAUTH_GOOGLE_CLIENT_SECRET` | Google OAuth |
