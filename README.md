# TimeHex

TimeHex is a personal time-tracking app. You log blocks of time into **buckets**
(categories), optionally tag them, run a live **flow** for the session you're
currently working on, and set **goals** with targets and periods. Daily **day
records** cache your goal progress so you can see how you're tracking over time.

It's a [Nuxt 4](https://nuxt.com) full-stack app — a Vue 3 frontend and an
H3/Nitro backend API in a single project — backed by PostgreSQL via
[Drizzle ORM](https://orm.drizzle.team). Architecture details (the
repository/service/DI layering, domain model, and conventions) live in
[`CLAUDE.md`](./CLAUDE.md).

## Prerequisites

- [Node.js](https://nodejs.org) `^22.22.3`, `^24.15.0`, or `>=26.0.0` (matching `engines.node` in `package.json`; `.node-version` names the major CI and the Docker image use) and [pnpm](https://pnpm.io) (`pnpm@9`, see `packageManager` in `package.json`)
- A PostgreSQL database

To run TimeHex rather than develop it, skip both and see
[Self-hosting with Docker Compose](#self-hosting-with-docker-compose).

## Setup

1. Install dependencies:

   ```bash
   pnpm install
   ```

2. Configure environment variables. Copy the example file and fill in real values:

   ```bash
   cp .env.example .env
   ```

   See [`.env.example`](./.env.example) for every variable and what it's for; the
   same list is documented in the table in [`CLAUDE.md`](./CLAUDE.md). At minimum
   you need `DATABASE_URL` and `NUXT_SESSION_PASSWORD`.

   Everything else is optional, and leaving a section unset switches that feature
   off rather than breaking the app:

   | Unset | What happens |
   |---|---|
   | `RESEND_API_KEY` | Accounts are created unverified. Email verification, forgot/reset password and the emailed account-deletion code are hidden and report that email is not configured. |
   | Turnstile keys | The CAPTCHA widget isn't rendered and isn't required; the signup and password forms still submit. |
   | Google OAuth | The "Sign in with Google" buttons are hidden. |
   | Apple (`APPLE_CLIENT_IDS`, `NUXT_OAUTH_APPLE_*`) | The "Sign in with Apple" buttons are hidden; `/api/auth/apple` rejects native identity tokens. With only the `NUXT_OAUTH_APPLE_*` signing key missing, the iOS app can still sign in, but deleting an account can't revoke its Sign in with Apple; the person is told how to do that themselves. |
   | `NUXT_PUBLIC_MARKETING_PAGES` | The home page is a short welcome, and the pricing page answers 404. Only the hosted instance needs it. |
   | `PADDLE_WEBHOOK_SECRET` | Billing is off: the Paddle webhook endpoint answers 404, every account reads as never subscribed, and every account is entitled to everything. Only the hosted instance needs it. |
   | `PADDLE_API_KEY`, `PADDLE_CLIENT_TOKEN`, `PADDLE_PRICE_ID` | Nothing can be bought: the pricing page says subscriptions aren't open and the settings page offers no checkout. The API key by itself enables the customer portal and the check with Paddle before an account is deleted. All of them also need `PADDLE_WEBHOOK_SECRET`. |

   To send email from your own instance, set `APP_URL` (its public address, which
   the links in emails open) and `EMAIL_FROM` (a sender on a domain verified in
   your Resend account) together with `RESEND_API_KEY`. Unset, they default to the
   hosted service's values: Resend refuses that sender for your key, and the links
   would open timehex.net.

   Accounts already linked to Google or Apple keep their unlink button even if the
   provider is later unconfigured.

3. Start the dev server on `http://localhost:3000`:

   ```bash
   pnpm dev
   ```

   Migrations are applied automatically on boot (see [Database](#database) below),
   so a fresh database is set up for you the first time the server starts.

4. Create your account at `http://localhost:3000/signup`.

   An instance with no account accepts the first signup whether or not
   `SIGNUPS_ENABLED` is set, and closes again as soon as that account exists.
   From then on only `SIGNUPS_ENABLED="true"` lets others sign up, through the
   form or through Google/Apple. Without `RESEND_API_KEY` the account is created
   unverified, which only costs you email-based password reset.

### HTTPS dev server (Safari)

Safari won't persist auth cookies over plain HTTP on localhost. To run the dev
server with SSL on `https://localhost:3000`:

```bash
pnpm ssl-dev
```

This expects `localhost.pem` / `localhost-key.pem` in the project root. Generate
them with [mkcert](https://github.com/FiloSottile/mkcert) after installing it:
```bash
mkcert localhost
```

## Commands

```bash
pnpm dev          # Start dev server (http://localhost:3000)
pnpm ssl-dev      # Dev server with HTTPS (Safari cookie support)
pnpm build        # Production build
pnpm preview      # Preview the production build locally
pnpm lint         # ESLint check (fails on any warning)
pnpm lint:fix     # ESLint auto-fix
pnpm typecheck    # Type-check the whole app (vue-tsc)
pnpm test         # Run the Vitest suite once
pnpm test:watch   # Run Vitest in watch mode
pnpm prettier . --write  # Format all files
```

Run `pnpm lint`, `pnpm typecheck`, and `pnpm test` before opening a PR. `pnpm ci:local` runs the whole CI suite on your machine.

## Browser extension

`extension/` is TimeHex for Chromium browsers, Firefox and Safari (macOS and
iOS): the running timer, today's goals, and triggers that start or stop timers
and redirect tabs as you browse. It signs in to any TimeHex server, self-hosted
ones included. It is a separate package:

```bash
pnpm --dir extension install
pnpm --dir extension dev      # Chrome with the extension loaded
pnpm --dir extension build    # Chrome, Firefox and Safari builds in extension/.output/
```

See [docs/browser-extension.md](docs/browser-extension.md).

## AI assistants (MCP)

Every instance serves an MCP server at `/mcp`, so ChatGPT, Claude, Gemini and
other assistants can read your time and, if you allow it, track it for you. See
[docs/mcp.md](docs/mcp.md).

## Database

PostgreSQL + Drizzle ORM. The schema in
[`shared/db/schema.ts`](./shared/db/schema.ts) is the single source of truth, and
migrations live in [`drizzle/`](./drizzle) and are committed to the repo.

Migrations are applied automatically when the server boots
([`server/plugins/00.migrate.ts`](./server/plugins/00.migrate.ts), on
[LS Layerbase](https://github.com/seanlindell/LS-Layerbase)), both in dev
and on production deploys — you normally never run them by hand. If they fail,
the server logs the error and exits rather than serving requests it can't
answer.

Point `DATABASE_URL` at an empty database and the first boot sets it up for you:
`0000_baseline.sql` creates the schema, the later migrations bring it up to
date, and `0010_seed_time_zones.sql` fills the `time_zones` reference table that
account settings point at. There is no seeding step to run yourself.

### Changing the schema

1. Edit `shared/db/schema.ts`.
2. Generate a migration:

   ```bash
   pnpm db:generate            # from schema changes
   pnpm db:generate --custom   # empty SQL file for data-only backfills
   ```

3. Commit the generated `drizzle/*.sql` and `drizzle/meta/*` files alongside the schema change.
4. Restart the server — pending migrations are applied on boot.

If you ever need to apply pending migrations manually without (re)starting the
server, run:

```bash
pnpm db:migrate
```

As on a deploy (see *Production*), stop every running instance of the old
release first. Some migrations clean up rows and rebuild cached days while
they hold locks, and a running instance can make them wait or fail.

## Production

```bash
pnpm build      # build
pnpm preview    # preview the build locally
```

When deploying the built output directly (without Docker), keep `drizzle/`
alongside `.output/` and start `node .output/server/index.mjs` from that shared
parent directory — or point `NUXT_LAYERBASE_MIGRATIONS_FOLDER` at `drizzle/`.
`pnpm preview` sets `NUXT_LAYERBASE_MIGRATIONS_FOLDER` to the checkout's
`drizzle/` folder automatically because `nuxt preview` runs inside `.output/`.

Build without `NUXT_APP_BASE_URL` and set `NUXT_APP_BASE_URL` at runtime only
(for example `/timehex/`) when serving the app under a subpath.

See the [Nuxt deployment docs](https://nuxt.com/docs/getting-started/deployment)
for hosting options. Deploys apply pending migrations automatically on boot.

Stop every instance of the old release before the new one starts; don't
overlap them. Some migrations empty a derived cache that the new release
computes differently (`0023`, which moved day boundaries onto the account's
time-zone history), and an old instance still serving would refill it with
values the new release then trusts. `docker compose up -d --build` already
stops the old container first.

### Self-hosting with Docker Compose

[`docker-compose.yml`](./docker-compose.yml) brings up the app and a
PostgreSQL 17 database. You need [Docker](https://docs.docker.com/get-docker/)
with Compose v2 (`docker compose`), nothing else.

1. Clone the repository and create your `.env`:

   ```bash
   git clone https://github.com/seanlindell/TimeHex.git
   cd TimeHex
   cp .env.example .env
   ```

2. Edit `.env`. Two values must change:

   - `NUXT_SESSION_PASSWORD` — a random string of at least 32 characters
     (`openssl rand -base64 32`). The server refuses to start, and says why
     in its log, while this is missing, shorter than 32 characters, still
     the `.env.example` placeholder, or plainly not random.
   - `POSTGRES_PASSWORD` — the password for the bundled database. Set it
     before the first start; the database volume keeps the one it was
     initialized with.

   `DATABASE_URL` is ignored under Compose — the app is pointed at the `db`
   service for you. Everything else is optional (see
   [Setup](#setup)); set `TIMEHEX_PORT` if port 3000 is already taken on the
   host.

3. Build and start:

   ```bash
   docker compose up -d --build
   ```

   The first start builds the image (a few minutes), waits for the database
   to be ready, then applies the migrations. `docker compose logs -f app`
   shows the progress, and `docker compose ps` shows the app as `healthy`
   once it is ready to serve.

4. Open `http://localhost:3000/signup` and create the first account. As in
   any fresh instance, the first signup is accepted even with
   `SIGNUPS_ENABLED` unset, and signups close again once the account exists.

To update, pull and rebuild — pending migrations are applied on boot:

```bash
git pull
docker compose up -d --build
```

The image's `HEALTHCHECK` calls `GET /api/health`, which answers `200`
once the migrations have run and the database answers a trivial query, and
`503` otherwise — so a container that has lost its database shows as
`unhealthy` in `docker compose ps`. The route needs no authentication and
reports nothing but `{"Status":"ok"}` or `{"Status":"unavailable"}`, so an
external uptime monitor or a reverse proxy's health check can use it too.

Your data lives in the `pgdata` volume; `docker compose down` keeps it and
`docker compose down -v` deletes it. The database is not published on a host
port. If you put a reverse proxy in front of the app, set `TRUSTED_PROXIES`
as described in [Running behind a reverse proxy](#running-behind-a-reverse-proxy).

### Running behind a reverse proxy

TimeHex rate-limits and logs authentication abuse by **client IP**. By default
it trusts only the direct socket peer, so a directly-exposed instance is safe
out of the box: a client cannot dodge a rate limit (or forge a security-log
entry) by setting its own `X-Forwarded-For` header.

If you run TimeHex behind a reverse proxy (nginx, Caddy, Traefik, a cloud load
balancer, Cloudflare, …), the direct peer is the proxy, so you must tell TimeHex
which peers are trusted before it will believe the forwarded client IP. Set
`TRUSTED_PROXIES` to the proxy's IP, a CIDR range, or a preset. Forwarded headers
are still ignored from any peer not on this list.

| Deployment | Setting |
|---|---|
| Proxy on the same Docker / private network | `TRUSTED_PROXIES="uniquelocal"` (or `private`, which also covers loopback) |
| A single known proxy | `TRUSTED_PROXIES="10.0.0.5"` or a CIDR like `10.0.0.0/24` |
| Cloud load balancer (unknown/rotating IP) as the only ingress | `TRUSTED_PROXIES="*"` — trusts the single nearest hop, reading only the IP the balancer appended |
| Cloudflare | `TRUSTED_PROXY_HEADER="cf-connecting-ip"` **and** trust Cloudflare's ranges (or your tunnel origin) in `TRUSTED_PROXIES` |

`TRUSTED_PROXY_HEADER` defaults to `x-forwarded-for`; set it to a single-value
provider header (`cf-connecting-ip`, `x-real-ip`, …) when your proxy uses one. It
is honoured only once the peer is a trusted proxy. When that header holds more
than one address (a proxy that appends to it), TimeHex takes the right-most one,
the address the trusted proxy wrote. Leave both unset for a directly-exposed
instance.

Rate limits count an IPv6 client per /64, the block one subscriber or host is
usually given, rather than per address.

## Contributing, support and security

- [CONTRIBUTING.md](CONTRIBUTING.md): how to propose a change
- [SUPPORT.md](SUPPORT.md): where to ask for help
- [SECURITY.md](SECURITY.md): how to report a vulnerability privately

## License

TimeHex is licensed under the [Apache License 2.0](LICENSE). Copyright 2026
Lindell Solutions LLC. The license covers the code, not the TimeHex name or logo:
see [TRADEMARK.md](TRADEMARK.md). Notices for bundled third-party software are in
[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
