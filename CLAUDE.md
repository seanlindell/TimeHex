# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

```bash
pnpm dev              # Start dev server (http://localhost:3000)
pnpm ssl-dev          # Dev server with HTTPS (required for Safari cookie support)
pnpm build            # Production build
pnpm lint             # ESLint check (fails on any warning)
pnpm lint:fix         # ESLint auto-fix
pnpm typecheck        # Type-check the whole app (nuxt typecheck / vue-tsc)
pnpm test             # Run the Vitest suite once
pnpm test:watch       # Run Vitest in watch mode
pnpm test:integration # Run the PostgreSQL-backed suite (see Testing and local environments)
pnpm test:integration:watch # The same suite in watch mode
pnpm test:e2e         # Build, then run the Playwright browser suite (see Testing and local environments)
pnpm test:e2e:only    # The browser suite against the last build, without rebuilding
pnpm test:dev         # Boot `nuxt dev` and check its pages hydrate (see The dev-server check)
pnpm ci:local         # Run the commit's CI jobs on this machine, for when GitHub can't (see Running CI)
pnpm prettier . --write  # Format all files

pnpm api:contract         # Record the API's shape after changing it (see Architecture → API versioning)

pnpm db:generate          # Generate a migration file from schema changes
pnpm db:generate --custom # Generate an empty SQL migration for data backfills
pnpm db:migrate           # Manually apply pending migrations (rarely needed; the server applies them on boot)
pnpm db:seed              # Fill a scratch database with sample data (see Testing and local environments)
pnpm db:audit             # Report bucket/tag/goal rows that break the validation rules (read-only)
pnpm billing:comp         # Grant, show or revoke complimentary plans, or grandfather every account (see Optional integrations → Billing)

pnpm --dir extension install    # The browser extension is its own package, with its own lockfile
pnpm --dir extension typecheck  # vue-tsc over the extension
pnpm --dir extension test       # Its Vitest suite (the trigger engine, the runner, sign-in)
pnpm --dir extension build      # Chrome, Firefox and Safari builds, into extension/.output/
```

When a change touches `extension/` or `shared/triggers/`, run the extension's
`typecheck` and `test` as well; CI runs them, and all three builds, in its
*Browser extension* job. The root `pnpm lint` already covers `extension/`. See
*Browser extension* under Architecture.

`docker compose up -d --build` is the self-host path: `Dockerfile` builds the
app into a runtime image holding only `.output/`, `drizzle/`, `LICENSE`,
`NOTICE` and `THIRD_PARTY_NOTICES.md`, and
`docker-compose.yml` runs it against a `postgres:17-alpine` service, wired to
`.env` (see the README, *Self-hosting with Docker Compose*). The image's
`HEALTHCHECK` calls `GET /api/health` (LS Layerbase's health probe over
`HealthRepository.ping`): 200 once the boot-time migrations have finished and
the database answers `SELECT 1`, 503 otherwise.
It is public and rate-limit-free by design, so keep it answering a fixed status
word and nothing else.

The checks are `pnpm lint`, `pnpm typecheck`, and `pnpm test` (a Vitest suite covering the service layer, under `test/`) — CI runs all three (`.github/workflows/ci.yml`), so run them before considering a change done. When you change a service, update or add its `test/services/*.test.ts` spec.

`pnpm test:integration` is a second suite, under `test-integration/`, that runs the same repositories and services against a real PostgreSQL database instead of mocks. CI runs it as its own job. Run it too whenever a change touches SQL, the schema, a migration, a transaction, or a multi-table write — see *The integration suite* below.

`pnpm test:e2e` is a third suite, under `e2e/`, that drives the built app in a real browser with Playwright: signup and login, the catalog forms, the timer, manual entries, the reports and the settings page, at a desktop and a mobile width, plus an axe accessibility scan of each of those screens (see *Accessibility* under Architecture). CI runs it as its own job. Run it when a change touches a page, a form, a component the smoke paths go through, the session, or how the app boots — see *The browser suite* below.

`pnpm test:dev` is a small fourth check, `e2e/dev-server.dev.ts`, that boots `nuxt dev` instead of the build and checks that its pages hydrate, and hydrate without a mismatch. CI runs it in the browser job, before the browser suite. Run it whenever a change touches `package.json`, `pnpm-lock.yaml`, `nuxt.config.ts` or the Vite setup, or what a page renders on the server — see *The dev-server check* below.

## Testing and local environments

Several agents frequently work in this repository at once, on one machine and
often across several worktrees. The rules below exist so that two of them cannot
end up sharing a port, a database, or each other's results. Follow them even
when you believe you are working alone: an agent cannot tell from the inside
whether it is the only one running, and the failure is silent — you get someone
else's numbers and no error.

If the repository contains a `.claude/local-env.md`, read it too. This section is
the policy; that file records where this particular machine keeps things.

### Pick the cheapest level that proves the change

1. **The checks** — `pnpm lint`, `pnpm typecheck`, `pnpm test`. Required for
   every change, and for most service-layer work they are the whole story: the
   Vitest suite mocks every repository (`test/helpers/mocks.ts`), so it needs
   neither a database nor a port and collides with nothing.
2. **The integration suite** — `pnpm test:integration`, when the change is about
   what the database does: SQL, the schema, a migration, a constraint, a
   transaction, a multi-table write, or anything whose correctness depends on
   which rows a range returns. It manages its own database and needs no setup
   (see *The integration suite* below), and takes seconds rather than minutes.
3. **The browser suite** — `pnpm test:e2e`, when the change is to a page, a
   form, a layout, the session, or the way the pieces connect: it signs up,
   clicks through the main workflows, and reads what the browser shows. It
   manages its own database and port like the integration suite (see *The
   browser suite* below), but it builds the app first, so it costs a minute or
   two rather than seconds.
4. **A dev server** — when the change is only observable over HTTP or in a
   browser and you need to look at it yourself: pages, components, routing, or
   an endpoint you want to call for real. Needs a port and a database;
   allocate both as described below.
5. **A production build** — `pnpm build`, then `node .output/server/index.mjs`.
   Only when dev and production genuinely differ, because this costs minutes
   where the dev server costs seconds. The cases that actually require it:
   - Anything gated on `import.meta.dev`, and anything about the Nitro output
     itself: the boot-time migration plugin, the preset, tree-shaken code.

### The integration suite

```bash
pnpm test:integration
```

That is the whole command. It needs no database, no port and no environment
variable, and it never touches a database anybody else is using:

1. It starts a **throwaway PostgreSQL cluster** in a temp directory, on a port
   the OS just said was free — not the machine's development server, and not a
   fixed port. It builds that cluster with **PostgreSQL 17, the version
   production runs**: on macOS it takes `initdb`/`pg_ctl` from Postgres.app's
   own `/Applications/Postgres.app/Contents/Versions/17/bin`, which is there
   even when a different major is on `PATH`. Failing that it falls back to
   `PATH` and warns that the run is the weaker signal, since range, locale and
   planner behaviour are the very things being asked about.
   `TIMEHEX_TEST_POSTGRES_BIN=/path/to/postgresql/bin` names the directory
   explicitly. The expected major lives in one place,
   `PRODUCTION_POSTGRES_MAJOR` in `test-integration/setup/cluster.ts`; keep it,
   the `postgres:` image in `.github/workflows/ci.yml`, and the deployment in
   step.
2. It creates a database named `timehex_integration_<pid>_<random>` and applies
   **the real migration chain to it from empty**, the same way
   `server/plugins/00.migrate.ts` does on boot. So every run is also a test that
   a fresh database can be built.
3. It runs the tests against the real repositories and the real DI container.
4. It **drops the database and stops the cluster afterwards, whether the run
   passed or failed.**

To run it against a server you already have — which is what CI does with its
service container — name it and the suite will use that instead of starting one:

```bash
TIMEHEX_TEST_POSTGRES_URL=postgres://postgres@127.0.0.1:5433/postgres pnpm test:integration
```

It still creates and drops its own database inside that server. Point this at
your own scratch server, never at the shared development one.

**When something fails**, the first failing test prints the database URL and the
tail of the PostgreSQL server log. To go and look at the rows it left behind:

```bash
TIMEHEX_KEEP_TEST_DB=1 pnpm test:integration
```

That keeps the database *and* leaves the cluster running — it prints how to
connect, and stopping it afterwards is then yours to do.

**What belongs in this suite** rather than in `test/`: anything whose answer
comes from PostgreSQL rather than from the code. Range and boundary semantics,
constraints and foreign keys, the order of a multi-table delete, transaction
rollback, what the driver hands back for a `bigint` or a `numeric`, and
behaviour under concurrent requests. Tests isolate themselves by creating their
own account (`test-integration/helpers/factories.ts`) rather than by truncating
tables, so they can share one database without seeing each other's rows.

Everything else stays in `test/`: `pnpm test` has to keep taking about a second,
because it is the one that runs on every change.

### The browser suite

```bash
pnpm test:e2e
```

That builds the app and runs the Playwright specs in `e2e/` against it. Like
the integration suite it needs no database, no port and no environment
variable, and it never touches anything anybody else is using:

1. It starts the same **throwaway PostgreSQL cluster** (or borrows the server
   named by `TIMEHEX_TEST_POSTGRES_URL`, which is what CI does) and creates a
   database named `timehex_e2e_<pid>_<random>`. `TIMEHEX_TEST_POSTGRES_BIN`
   and `TIMEHEX_KEEP_TEST_DB` mean what they mean for the integration suite.
2. It starts the **production build** (`.output/server/index.mjs`) on a port
   the OS just said was free, pointed at that empty database, with
   `SIGNUPS_ENABLED=true` and every optional integration off. The app applies
   the migration chain itself at boot, so every run is also a test of a
   fresh-database boot. It runs the built server rather than `pnpm dev` so the
   suite exercises the real Nitro build output.
3. Each test worker signs up one account through `/api/auth/signup` and reuses
   its session; tests that are about signing in start without one. Every
   browser context declares `America/New_York` as its timezone — that is the
   zone signup saves, and the one every server read path agrees on — so
   "today" is the same day for the test and the app whatever the host's clock
   says. Each worker also presents its own client IP in `X-Forwarded-For`
   (the server trusts loopback for this run), so workers cannot spend each
   other's signup and login rate-limit budget.
4. It stops the app, **drops the database and stops the cluster afterwards,
   whether the run passed or failed.**

`pnpm exec playwright install chromium` is a one-time step after
`pnpm install`; CI does it itself. `pnpm test:e2e:only` skips the build and
runs against whatever `.output/` holds — fine while iterating on a spec, wrong
the moment app code has changed.

**When something fails**, the report opens itself locally (`pnpm exec
playwright show-report` reopens it), and `test-results/` holds, per failed
test, a screenshot, a video and a trace (`pnpm exec playwright show-trace
test-results/<test>/trace.zip`), plus `app-server.log` with the server's
output for the whole run. CI uploads the same directories as an artifact.
`pnpm exec playwright test --ui` and `--headed` run the suite where you can
watch it; `--debug` steps through one test.

Things worth knowing when a spec misbehaves:

- `Rate limit exceeded (signupIp)` in a signup alert means more than five
  signups reached one client IP inside an hour. A fresh database per run and a
  client IP per worker make that impossible unless a spec signs up in a loop.
- The catalog and entry forms finish with `router.back()`, so a spec reaches
  them by clicking from the list page, never by `page.goto("/bucket/5")`.
- After `page.goto`, use `nav.open()` (`e2e/support/nav.ts`): `goto` resolves
  before Nuxt has hydrated, and a click or a typed value before that is lost.
- In this sandbox, starting a local cluster fails with `shmget: Operation not
  permitted`, exactly as it does for the integration suite; point
  `TIMEHEX_TEST_POSTGRES_URL` at a running server or run outside the sandbox.
- `e2e/extension.spec.ts` loads the Chrome build of the browser extension, so
  run `pnpm --dir extension build:chrome` first (locally it skips itself
  without one; CI builds it). It clears `extraHTTPHeaders`: the worker's
  `X-Forwarded-For` would reach the extension's own requests, and the
  server's CORS answer to an extension allows no such header.

**What belongs in this suite**: whether the pieces are connected — a page
renders, a form posts, the session sticks, the database answers. Not whether
the numbers are right; that is `test/` and `test-integration/`, which are
faster and point at the line. Keep it to the handful of workflows a user would
notice were broken within a minute.

### The dev-server check

```bash
pnpm test:dev
```

The production build never pre-bundles dependencies; `nuxt dev` does, with
Vite, before it serves any of them. When that pre-bundle fails, the dev server
still renders every page but holds the requests for the bundled files forever,
so nothing hydrates and no button or form works, while lint, typecheck, the
unit and integration suites and the browser suite all pass. A lockfile that
held `@tiptap/core` at an older version than the extensions importing from it
did exactly that (`[MISSING_EXPORT] "getPreviousBlockSibling" is not exported
by @tiptap/core`).

This check (`playwright.dev.config.ts`, `e2e/dev-server.dev.ts`) uses the
browser suite's global setup with `nuxt dev` in place of the build: the same
throwaway database, `TIMEHEX_TEST_POSTGRES_URL` and `TIMEHEX_KEEP_TEST_DB`, and
a free port, with the address read from the dev server's banner. It opens the
signed-out pages and a few signed-in ones, fails on a page that does not
hydrate or a dev log that reports a failed pre-bundle, and takes about 15
seconds. `test-results/dev-server.log` holds the dev server's output.

It also fails on any hydration mismatch Vue reports on those pages (#246), and
runs the tests tagged `@mobile` a second time at a phone width (the
`dev-mobile` project). This guard lives here rather than in the browser suite
because a production build does not compare attributes while hydrating: a
`style` or `class` that differs between the server and the browser is neither
reported nor corrected there, and the page simply keeps the server's value.
Under `nuxt dev` Vue reports every mismatch, with the element and both values.
Any spec can opt in with `test.use({ failOnHydrationMismatch: true })`
(`e2e/support/fixtures.ts`, `e2e/support/hydration.ts`); under the browser
suite that catches only text and node mismatches.

It runs `nuxt dev` in your checkout, which writes `.nuxt/` and Vite's cache
(`node_modules/.cache/vite`) just as `pnpm dev` does, so stop your own dev
server in the same worktree first. When a lockfile change will not pre-bundle,
remove the stale entries for the packages concerned from both the `packages:`
and `snapshots:` sections of `pnpm-lock.yaml` and run `pnpm install`, which
re-resolves just that subtree. `pnpm update` rewrites unrelated `package.json`
ranges on pnpm 9, and `pnpm.overrides` does not move a stale snapshot.

The `pnpm.overrides` in `package.json` and `extension/package.json` each clear a
security alert where the parent package named in the key still asks for a
vulnerable version. When that parent's own range allows a patched one, remove
the override.

### The heavy-work lock

`pnpm test:e2e`, `test:e2e:only` and `test:dev` run one at a time on a machine:
each takes `~/.timehex-hackathon/heavy.lock` through `scripts/heavy-lock.mjs`,
and a second one waits. A browser suite next to an Xcode build overloads the
machine, and then both fail on timeouts. Run other heavy work, an `xcodebuild`
or a Gradle build, under the same lock:

```bash
node scripts/heavy-lock.mjs xcodebuild ...
```

- A run may wait several minutes before it starts, so run it in the background.
- `lockf -k ~/.timehex-hackathon/heavy.lock pnpm test:e2e` still works: the
  script sees that its parent holds the lock and does not wait for it.
- Never run `pnpm ci:local` under this lock. It holds a lock of its own while
  its browser job waits for this one, so two runs could wait for each other.

### Running CI

CI runs on GitHub, on every pull request and every push to `main`:
`.github/workflows/ci.yml`, plus `ios-ci.yml` and `android-ci.yml` when the
files they cover change. **Every job that runs has to pass on a pull request's
final commit before you hand it to the user or merge it, and again after any
later push.** `gh pr checks <number>` lists them. A skipped job has tested
nothing.

A workflow on a pull request from a fork waits until the user approves the run.
Never approve one yourself: it runs somebody else's code.

#### When GitHub can't run it

```bash
git push && pnpm ci:local
```

This runs the same jobs on our own machine. Use it when GitHub's runners are
down or badly delayed, when the account can't start jobs, or to find a failure
before you push. It takes about five minutes, or longer with the iOS job, so run
it in the background.

- It tests the **commit**, not your working tree: a clean checkout of `HEAD` (or
  of the commit you name), merged with `origin/main` as GitHub does it, without
  your untracked files or your shell's variables.
- It runs the jobs the changed files call for, or all of them with `--all`.
- It posts each job on the commit as a GitHub status named `Local CI / …`,
  which the pull request lists with its checks. The commit must be pushed
  first. When you hand over a pull request on these instead of GitHub's jobs,
  say so.
- The Android job needs JDK 17 in `JAVA_HOME` and the Android SDK in
  `ANDROID_HOME`, with the platform and build tools `android-ci.yml` installs
  (`android/README.md`). Both pass through from the shell that starts the run.
- One run at a time per machine; a second one waits for the first. Don't work
  around the lock: suites that compete for the machine fail on timeouts.
- Logs, and Playwright's traces when a test fails or is flaky, are under
  `~/.timehex-ci/results/`. A status that says `flaky` passed only on a retry:
  find out why instead of ignoring it.
- It can't show a problem that only appears on Linux or on the Node version in
  `.node-version`.

The jobs are listed in `scripts/ci-jobs.mjs`, and
`test/scripts/ciJobs.test.ts` fails when `.github/workflows/` has a job that is
missing there. It does not compare the steps, so change those in both places.

To switch the GitHub jobs off for a while, set the repository variable:
`gh variable set RUN_GITHUB_CI --body false`. Any other value, or none, leaves
them on. It has to work that way round because GitHub passes no repository
variables to pull requests from forks; the same test checks it.

### Ports

- **3000 and 3001 belong to the human**, for `pnpm dev` and `pnpm ssl-dev`.
  Never take them.
- **Agents use 3100 and up**, scanning for the first free port before starting:
  ```bash
  lsof -nP -iTCP:3100 -sTCP:LISTEN
  ```
- **Never trust the port you asked for.** `nuxt dev --port 3100` does not fail
  when 3100 is busy — it quietly increments and serves on 3101 instead. Read the
  actual URL out of the startup banner and use that one.
- **Never reuse a server you did not start**, however convenient it looks. It
  may be serving a different worktree, in which case every result you get is
  about someone else's branch. To find out who owns one:
  ```bash
  lsof -nP -iTCP:3000 -sTCP:LISTEN    # the PID listening there
  ps -o pid=,ppid=,command= -p <PID>  # what it is running
  lsof -a -p <PID> -d cwd -Fn         # which worktree it is serving
  ```
- The built server reads its port from the environment (`NITRO_PORT`, then
  `PORT`): `PORT=3100 node .output/server/index.mjs`.

### Databases

**Create your own whenever you need to run the app.** Not "when you plan to
write" — the boundary between a read-only check and an accidental write is not
visible in advance, and the shared dev database is the human's working data.

Since a fresh database now initializes itself, this is cheap: `createdb`, point
`DATABASE_URL` at it, and the boot-time migration plugin
(`server/plugins/00.migrate.ts`) applies the whole chain, time-zone seed
included. No dump, no manual seeding.

```bash
createdb timehex_agent_<slug>

DATABASE_URL=postgres://localhost:5432/timehex_agent_<slug> \
  NUXT_SESSION_PASSWORD=$(openssl rand -hex 32) \
  SIGNUPS_ENABLED=true \
  pnpm dev --port 3100
```

Name it `timehex_agent_<slug>`, where `<slug>` is your worktree or branch, so
that anyone listing the databases can see whose it is.

**`DATABASE_URL` has to be set on every single command that touches the
database** — the server, the seeder, `psql`, anything. Most agent harnesses give
each command its own shell, so an `export` in one does not survive into the
next, and a command that inherits nothing does not fail: `shared/db/index.ts`
loads dotenv, so it silently connects to whatever `.env` names, which is the
human's shared dev database. (An explicitly set `DATABASE_URL` does win over
`.env` — dotenv never overwrites a variable that is already set — which is
exactly why setting it every time is enough.)

Then give yourself an account and some data to look at:

1. **Sign up through the running app** rather than writing a user row by hand —
   password hashing lives behind `hashPassword`, a Nitro-only auto-import that a
   standalone script cannot call. A fresh database accepts its first signup on
   its own; `SIGNUPS_ENABLED=true` keeps it open for any account after that.
   Posting a `deviceName` to `/api/auth/signup` takes the native path,
   which skips Turnstile and hands back an API key instead of a session. Choose
   your own password and report it if the human needs to sign in later.
2. **Seed it** — this adds buckets, tags, three goals and three days of entries
   to the account:
   ```bash
   DATABASE_URL=postgres://localhost:5432/timehex_agent_<slug> pnpm db:seed
   ```
   `--full` makes it ninety days and `--days N` any other span. The generated
   history deliberately falls short of some goals and overruns others, so
   completion percentages vary rather than sitting at 100%. It refuses to run
   twice against one account and refuses to guess when a database holds more
   than one (`--email` picks). It reports which database it wrote to; check that
   line if you are unsure the variable was picked up.

Do not hand-write `day_records` or `day_record_goal_instances`. They are a
derived cache that `DayRecordService.getDayRecord` recomputes whenever a day's
cached percentage is *missing*, so an empty table is correct and self-healing,
whereas invented percentages hide real bugs in the percentage math. Note the
strength of "missing": a row holding `0.00` reads back as the number zero, which
is not null, so it is served from cache rather than recomputed. That is why
`pnpm db:seed` deletes the account's cache rows instead of assuming there are
none — merely opening the month report before seeding writes a 0% row for every
past day on screen.

### Clean up before you report the work finished

- **Stop every server you started.** Always.
- **Revert local-only config you touched**, including any entry you added to
  `.claude/launch.json` — that file is gitignored, so it is shared by every agent
  on the machine and never shows up in a diff to remind you.
- **Drop your scratch database when the work succeeded**: `dropdb
  timehex_agent_<slug>`. When something failed, keep it so the failure can be
  examined, and say so explicitly in your final report, naming the database.
- **Leave `.env`, ports 3000/3001, and the shared dev database exactly as you
  found them.**

### Environment quirks, so nobody rediscovers them

- **`.env` is unreadable to you**, by both the sandbox and
  `.claude/settings.json`. Don't try; pass what you need on the command line, and
  ask the human for anything you genuinely cannot supply yourself.
- **`pnpm`, `gh` and the PostgreSQL client tools are not on the harness `PATH`.**
  See `.claude/local-env.md` for where this machine keeps them.
- **`curl` and `wget` are denied.** Use `node -e` with `fetch` for HTTP calls.
- **Don't rely on `.env` reaching the built server.** It is loaded as a side
  effect of `shared/db/index.ts` rather than by the framework, which makes the
  ordering against Nitro's own runtime config an implementation detail. Export
  what a minimal-environment test needs, explicitly.

## Architecture

This is a **Nuxt 4 full-stack monorepo** — one app serving both the Vue 3 frontend and the H3/Nitro backend API.

### Server: repository / service / DI layering — follow this for all new work

**The server side uses a layered, dependency-injected architecture. Match it for every change: a new endpoint or any new database access MUST go through these layers. Do not call `db`/Drizzle from an endpoint, and do not put business logic in endpoints.**

The flow is **endpoint → service → repository → db**:

- **Repositories** (`app/utils/server/repositories/`) — the *only* place that touches Drizzle. Each method is a single, focused query and runs against `getDb()` (from `shared/db`), **not** the bare `db` export. `getDb()` returns the active transaction when one is open (see Transactions below) and the connection pool otherwise, so the same method works inside or outside a transaction. Interfaces live in `repositories/interfaces/I*Repository.ts`; their row models (one per table, snake_case fields) live in `shared/types/repository/`.
- **Services** (`app/utils/server/services/`) — all business logic. They depend on repositories (and occasionally other services), perform ownership/validation checks, and map repository rows to service/view models. Interfaces live in `services/interfaces/I*Service.ts`. If a service gets busy, split it into a sub-service.
- **DI container** (`server/container.ts`) — `registerServices` registers every repository and service as a singleton (constructor injection by parameter name), and `AppContainer` names them. The container machinery is LS Layerbase's (see *LS Layerbase* below): `server/plugins/01.container.ts` builds it with `defineContainerPlugin(registerServices)` and attaches it to each request, and endpoints resolve from it with `resolve(event, "xxxService")` (`server/utils/resolve.ts`, typed from `AppContainer`; `resolve("xxxService")` uses the root container outside a request). **Register any new repository or service here.** The endpoint unit tests stub `resolve` globally in `test/setup.ts`; the integration suite builds the same container with the layer's `buildContainer(registerServices)` (`test-integration/helpers/container.ts`).
- **Transactions** — when a service method performs **multiple dependent writes**, wrap them in a single transaction so they commit or roll back together. Inject `transactionManager` (`ITransactionManager`) and call `await this.transactionManager.run(async () => { ...writes... })`; every repository call inside the callback automatically uses the transaction via `getDb()`, so repository methods need no `tx` parameter. Keep validation/ownership reads *before* `run()` (fail fast, no transaction overhead) and derived cache refreshes (e.g. `dayRecordService.getDayRecord`) *after* it. `run()` returns its callback's value and reuses an already-open transaction rather than nesting. `TransactionManager` (`app/utils/server/TransactionManager.ts`) is the one place besides `getDb()` that touches Drizzle's transaction machinery, so services never import `db` directly. For a read spanning several tables that must agree with itself (the data export), `transactionManager.runReadOnlySnapshot(...)` runs the callback in one read-only REPEATABLE READ transaction instead.
- **Models:**
  - `shared/types/repository/` — DB row shapes (snake_case), returned by repositories.
  - `shared/types/service/` — service models with **PascalCase** members (e.g. `Id`, `TimeBucketId`); one per table, mirroring the row model. The capitalization distinguishes them from repository models.
  - `shared/types/view/` — view models for frontend-facing shapes that synthesize multiple tables (e.g. `EditGoalView`, `CurrentFlowView`, `EntryView`), plus `ActionResult<T>` (the one model with an interface + class implementation).

- **Validation** — `shared/utils/catalogValidation.ts` holds the rules for the name/code/color trio that buckets, tags and goals share, plus the goal-specific weight, bucket and range rules. Services call it on the way to the database (the server is the authority), and the web forms call the same functions so a rejection is visible before the round trip. Everything there takes `unknown`, because a request body is whatever the client posted. On an edit, a field submitted exactly as it is already stored is exempt — rows written before the rules existed are not rewritten, and `pnpm db:audit` reports them.

**Endpoint conventions** (`server/api/`, file-based Nitro routing):
- Keep endpoints thin: authorize → resolve a service → return its result. A little input parsing/validation is fine; no business logic, no `db`, no repository objects or repository models.
- Every endpoint authorizes via `authorizeRequest()` (`app/utils/authorizeRequest.ts`), which accepts an `Authorization` header (API key) or falls back to the Nuxt session (`requireUserSession()`). A few account endpoints use `requireUserSession()` directly.
- **GET** endpoints return the appropriate service/view model directly.
- **POST** endpoints return an `ActionResult<T>`: `Success` = whether the action happened, `Message` = developer-facing feedback, `ResponseObject` = any data the frontend needs for conditional logic.
- Request-scoped concerns **stay in the endpoint** (they are Nitro auto-imports not available inside `app/utils/server`): sessions (`setUserSession`/`requireUserSession`/`clearUserSession`), `verifyTurnstileToken`, OAuth (`defineOAuthGoogleEventHandler`/`sendRedirect`), and password crypto (`hashPassword`/`verifyPassword`). Pass already-hashed values into services.

**Accessibility** (#168 set the baseline; `e2e/accessibility.spec.ts` keeps it):
- Every page has exactly one `h1` (visually hidden with `sr-only` where the
  design has no title), and headings below it go in order. A widget title is
  an `h2`.
- Anything that responds to a click is a `<button>`, a link (`NuxtLink`,
  `ULink`, `UButton :to`) or a Nuxt UI control — never a `div` with
  `@click`. Navigation is a link, an action is a button. The title above a
  `UCollapsible` is `CollapsibleTitle`, which renders a button with
  `aria-expanded` inside the heading.
- An `aria-label` on a control that also shows text contains that text, in
  order (WCAG 2.5.3, axe `label-content-name-mismatch`): the catalog cards
  read `Edit bucket <Code> <Name>`. axe joins stacked block elements with no
  space, so the cards put a `{{ " " }}` between the code and the name.
- Icon-only controls carry an `aria-label`; decorative icons and inline SVGs
  carry `aria-hidden="true"`.
- Form fields sit in a `UFormField` with a `label` (auth screens included),
  password and email inputs carry `autocomplete`, and a form submits on Enter
  through a real `<form @submit.prevent>` with a `type="submit"` button.
  Inline error alerts sit in a `role="alert"` wrapper so they are announced.
- `UModal` always gets a `title` and a `description`.
- A `UCheckbox` inside a `UForm` carries a `name` only when the form
  validates that field. With a name, Reka UI renders a hidden native input
  inside the checkbox button for native submission, which axe reports as a
  nested, unlabelled control; the app posts JSON, so the input does nothing.
- Raw links and buttons get the `focus-visible:outline-*` classes the existing
  ones use, and animated transitions add `motion-reduce:transition-none`.
- The spec runs axe (`@axe-core/playwright`) at WCAG 2.2 AA plus best
  practice on the auth, legal, dashboard, catalog, timer, day, month,
  entry-query and settings screens, and drives the collapsibles, cards and calendar from
  the keyboard. Accepted exceptions live at the top of that spec with a
  reason, and are mirrored here:
  - Reka UI's hidden native form inputs (`input[data-hidden]`) are not
    scanned: every named Nuxt UI control inside a form renders one for a
    native submit, clipped and `tabindex="-1"` but not `aria-hidden`, so axe
    reports it unlabelled. The visible control carries the label.
  - The widget drag handle is mouse-only: reordering has no keyboard path
    yet, and the handle is labelled so a screen reader can say what it is.
  - `primary` is the brand emerald (`app/app.config.ts`). In light mode
    `app/assets/css/main.css` uses the 700/800 shades of `primary`, `error`,
    `warning` and `success`, so white-on-colour buttons, tinted alerts and hovered
    outline buttons clear 4.5:1, and `app.config.ts` steps a hovered or
    pressed solid button to a fixed darker shade instead of Nuxt UI's 75%
    tint. Keep any new semantic colour to that standard, and paint brand and
    navigation accents with `primary` rather than a Tailwind palette colour.
- Manual checklist for a change to navigation or a dialog, at a desktop and a
  mobile width: Tab reaches every control in reading order; focus is visible
  on each; Enter or Space activates it; Escape closes the dialog and returns
  focus to the opener; VoiceOver reads the page title, the landmark
  (`nav`, `header`, `main`) and each control's name.

**Frontend conventions** (`app/`): the frontend uses `$fetch()`/`useFetch()` to call `/api/*`. Give every call an explicit return type (`useFetch<Tag[]>(...)`, `$fetch<IActionResult<null>>(...)`) and consume the PascalCase service/view-model fields.

**Look and layout** — the shared pieces live in `app/assets/css/main.css`; use them instead of restating them:
- **Type** is Manrope, bundled from `@fontsource-variable/manrope`. `display` is for page titles, scores and totals, `code` for a bucket, tag or goal code. Labels are in sentence case, never all capitals. Charts read the same family through `useChartTheme()`, since a canvas inherits no font.
- **Colour**: the neutrals are `pine` (green-tinted greys), `panel` is the one card style, and the page behind panels is `--th-shell`. A colour the user picked is painted in four ways: as it is on bars and dots (`swatch` gives a filled bar an edge, so white shows on a light track), at `--th-tint` behind a code, through `ink` for text (`class="ink" :style="{ '--ink': color }"`), which keeps the hue and holds the lightness where it reads at 4.5:1, and through `edge` for a border (the same `--ink`), which moves only a near-white or near-black one. Text on a solid user colour takes `inkOn(color)`. `BucketCode`, `TagChip`, `GoalDot` and `CatalogCard` already do this.
- **A score's colour** (red to cyan) is `getGradientColor(percentage)`: the same bright colours in light and dark mode, and in the iOS app. The user chose them over deeper ones for light mode, so don't darken them for contrast; the number is always beside the colour as text. Where the number itself takes the colour, it goes through `ink`.
- **Asking before deleting** is `ConfirmationPopup`: its `body` names the thing (`Delete Work (WORK)?`), and `confirm-label` repeats the button that opened it.
- **Navigation** has one list, `mainNavigation()` (`app/utils/navigation.ts`), which `MainSidebar` (from `md` up) and `MobileTabBar` (below it: three tabs, the rest behind *Menu*) both read. The sidebar folds to icons: by itself below `lg`, or with its button, which is not remembered across visits. Style by its state with the `nav-wide:` variant.
- **Layout follows the room, not the window.** The open sidebar takes 232px, so a page with columns uses container queries (`@container`, `@min-[56rem]:`), and the month calendar measures itself. Use window breakpoints for what the window decides: the header, the sidebar, the tab bar, dialogs. `short:` matches a screen under 25rem high (a phone on its side, 400% zoom), where nothing may stay pinned over the content.
- **Lengths of time** to read are `formatHoursMinutes()` (`6h 45m`); the running timer and Entry Query's totals, which people copy or watch tick, keep `6:45:00`.
- **The hexagon** (`HexScore`) is the day's score wherever it appears large; `DayBand` is a day's 24 hours in its entries' colours. Both are pictures: the numbers are always beside them as text.

**The phone apps' look** is the website's (colours, Manrope, the hexagon, the day band) inside each phone's own navigation, lists and controls. Each app paints from one `Palette` that uses the names in `main.css`, so a colour that changes there changes in `ios/TimeHexShared/DesignSystem/Palette.swift` and `android/…/ui/theme/Palette.kt` too. A screen reads colours from the palette and never names its own, and a user's colour goes through `ink`, `edge` and `tint` as on the web: that is what lets a theme (#378) recolour both apps from one value. The Google sign-in button is the exception: Google's branding guidelines fix its logo, font and colours. See *Look and theme* in `ios/README.md` and `android/README.md`. The Apple Watch app keeps its own look.

**Sizing by screen width** (#246): the server cannot know the window width, so never compute a size from it in script (`window.innerWidth`, `useWindowSize()`) for markup the server renders — the server and the browser disagree, and a production build keeps the server's value. Size with Tailwind breakpoint classes instead (`class="text-[25px] md:text-[50px]"` on an icon, `h-[220px] md:h-[260px]` on a chart's box; `BaseChart` fills its parent when given no `height`). Where a number is unavoidable (Entry Query's donut, `useDonutSize`, which also caps it at its box's width, down to its small size), read `useMediaQuery("(min-width: 48rem)")` (Tailwind's `md` is 48rem, and a media query's rem follows the browser's default font size, so `768px` would part from the CSS). It is false on the server but already true while a desktop browser hydrates (VueUse asks `matchMedia` during setup), so read it only inside `<ClientOnly>` or in markup the server never renders, and size the placeholder with the same breakpoint in CSS.

**Times of day** (#356): an account chooses Automatic, 12-hour or 24-hour (`settings.clock_format`), and everything that shows a time of day follows it. Format one with `formatClock` (or `formatWallClock`, `formatHour`, `clockPattern`) from `shared/utils/clockFormat.ts`, never with a Luxon time preset or a pattern of its own, and take the clock from `useClockFormat()`: `hourCycle("h12")` names the clock that place uses under Automatic, and `localClock()` follows the reader's locale there, so it is only for what the server never renders. A time input gets its clock through `InputTimestamp`. The settings come from `useAccountSettings()`, one shared read that is in the server's payload. Durations and data-export timestamps don't follow the setting. The browser extension bundles the same file, so keep it free of imports. The phone apps follow the setting too, each through an `AccountSettingsStore`, which also saves the settings the apps can change; under Automatic, and for a value they don't know, they use the device's 12/24-hour preference. A server that sends no `ClockFormat` can't save one either, so the apps hide the picker then. On iOS the clock travels in the environment's locale: format with `ClockText`, and a `DatePicker` needs nothing. On Android, format with `clockFormatter` or `ClockText` and take the clock from `LocalIs24HourClock`, never from `FormatStyle.SHORT` or `is24HourFormat` directly.

**Icons** — one set, [Lucide](https://lucide.dev), which is also what Nuxt UI's own controls default to. Name an icon `i-lucide-<name>` as a literal string (`<Icon name="i-lucide-tag" />`, `icon="i-lucide-plus"`): `nuxt.config.ts` scans the source for those literals and compiles them into the client bundle, serves the rest from the locally installed `@iconify-json/lucide`, and turns off the fallback to `api.iconify.design`, so an icon from any other collection — or a name assembled at runtime — renders as nothing rather than reaching the network. `e2e/icons.spec.ts` checks that the icons on a few screens are drawn and that the browser requests nothing from another origin. Every icon is 1em, the size of the text around it: `icon.cssLayer` in `nuxt.config.ts` keeps the icon CSS outside Tailwind's cascade layers, so it beats the `size-*` utilities Nuxt UI and the app put on icons. Size an icon with its `size` prop or a `text-*` class, never `size-*`; `e2e/icons.spec.ts` fails when an icon is not 1em. Lucide is outline-only; where a filled state matters (the favourite star in `GoalsList.vue`) render the icon with `mode="svg"` and fill its paths. The Google and Apple sign-in marks are brand artwork and stay inline SVG. Lucide's license notices are in `THIRD_PARTY_NOTICES.md`; add to that file when another asset set is bundled.

**Legal pages** — `/terms`, `/privacy`, `/refund` and `/contact` (#124) are public: the `auth` layout and no middleware, so neither a guest nor a signed-in user is redirected. They share `LegalPage.vue`, and every fact about who runs the hosted service (the operator, which must match the Paddle account exactly, the support address, the hosting provider, the backup retention, the last-updated date) lives once in `app/utils/legal.ts`. Change a policy's wording there and bump `lastUpdated`. The refund guarantee stays unconditional — `test/legal/legalPages.test.ts` fails on a qualifier — and the privacy policy has to keep matching what the schema stores and what `UserService.deleteAccount` removes. Any change to what the app keeps in the browser (a cookie added, removed, or given a new purpose or lifetime; a localStorage or sessionStorage key added, removed, or holding something new) updates the privacy policy's *Cookies and local storage* section and `lastUpdated` in the same change. `test/legal/browserStorage.test.ts` fails when the source writes a cookie or storage key missing from its list, or when the policy no longer mentions what the list expects. It counts only plain writes whose name it can read, so that harmless code never fails it: an unusual write, a changed lifetime or purpose, and what a dependency stores are yours to check by hand.

**Landing and pricing pages** — `/` and `/pricing` (#123) use the `public` layout (`PublicHeader`, `PublicFooter`; the legal pages reuse both). Paddle's domain review reads them, so they describe only what the app does today. Both are off unless `NUXT_PUBLIC_MARKETING_PAGES` is `"true"` (runtime config, so no rebuild; read it with `useMarketingPages()`): `/` is then a short welcome, `/pricing` a 404, and nothing may link to it or name the price, so put any new pricing text behind the same check. Paddle's review needs them on. The browser suite runs with them on, and one test in `e2e/landing.spec.ts` covers them off. The price lives once in `app/utils/pricing.ts`; the payment answers on `/pricing` restate `/terms` and `/refund`, and `test/legal/pricing.test.ts` fails when they part. The page says subscriptions aren't open unless `GET /api/billing/config` reports a checkout (#133); the settings page's subscription section names the price only while the marketing pages are on. The App Store release has a sentence there to replace. Both pages link to the source code through `sourceCodeUrl` (`app/utils/sourceCode.ts`). `useSignupsOpen()` hides the signup buttons on an instance that refuses signups. The screenshots (`app/assets/screenshots`, a light and a dark file each, shown by `PublicScreenshot`) are the real web and iOS apps on a scratch database of invented data: retake them when those screens change, and never from a real account. A new public page also goes into `ANONYMOUS_PUBLIC_PAGES` (`server/utils/requestSecurity.ts`).

When adding a feature, work bottom-up: add the repository method(s) → the service method (logic + model mapping) → register anything new in the container → call the service from a thin endpoint → type the frontend call. Use an existing slice (e.g. `TagService`/`TagRepository`, `BucketService`, `EntryService`) as a template.

**Keep the public API docs in sync.** The public API is documented by the routes themselves: each public route file opens with `defineRouteMeta({ openAPI: { tags, summary, description, parameters, requestBody, responses } })`, `server/utils/publicApiSpec.ts` assembles those into the OpenAPI 3.1 document served at `GET /openapi.json`, and `app/pages/apidocumentation.vue` renders that document (only its Authentication, Validation and Versioning sections are hand-written). Whenever a change alters the shape of the API — adding/removing an endpoint, or changing a request or response shape — update the route's metadata in the same change; the page follows with no edit. Nitro reads the metadata at build time and keeps plain literals only (no imports, constants, spreads, template strings or negative numbers, and it drops `null`/`false`/`0` from arrays), so write it out in full; a schema several routes share goes under `$global.components.schemas` in one of them and is referenced with `$ref`. `test/openapi/routeMeta.test.ts` reads the route files the same way and fails when a public route has no metadata, when an internal one no client calls has some, when a value would not survive extraction, or when a `$ref` points nowhere. The `auth`, `email`, `test`, `utilities` and `user` domains and the billing webhook are internal (`INTERNAL_ROUTE_PREFIXES` in `publicApiSpec.ts`) and stay undocumented; a new internal route outside those prefixes goes on that list. Nitro's own `/_openapi.json` (which lists every route) is dev-only: leave `nitro.openAPI.production` unset.

**API versioning.** The apps and the extension talk to servers of any age, so the API has a version: `GET /api/version` (public) answers `ApiVersion` and `MinimumClientApiVersion`, both derived from `API_CHANGELOG` in `shared/api/changelog.ts`, which the documentation page also lists. The rules are at the top of that file. **Any change to the API's shape adds an entry there and then runs `pnpm api:contract`**, which records the shape in `test/openapi/apiContract.json` (never edit it by hand) and refuses a changed shape under a version that is already on `main`; `test/openapi/apiContract.test.ts` fails until both are done.
- **Each client holds its own two numbers**, the version it was built for and the oldest server it works with, in `ios/TimeHexShared/Networking/ServerCompatibility.swift`, `android/…/api/ServerCompatibility.kt` and `extension/lib/version.ts`. When a client starts to need something a later version added, raise its oldest server. When it has stopped using everything deprecated so far, raise its built-for version. `test/openapi/clientVersions.test.ts` fails when a client is too old for the server in the same commit. A version read that fails never blocks a client.
- **Don't break clients in place.** Add the new form next to the old one, mark the old one `deprecated`, and remove it no sooner than six months later with a `removed` change, which is what raises the minimum. Only a security fix may skip the wait. A new value in a response's enum, a value that becomes nullable and a new required request field all break clients.
- **A changed meaning needs an entry too**, when the same field comes to carry something different. No test can see that one.
- **Internal routes the clients call** (sign-in, settings, timezones, …) are part of the contract although they stay out of the public documentation: they are listed in `CLIENT_ROUTES` (`publicApiSpec.ts`) and declare `defineRouteMeta` without `tags`. A test reads the clients' sources and fails when one calls an internal route that is not listed.

> Note: a few complex reporting reads (`record/*`, `composite/day`, `composite/percentage`, `watch/percentages`) intentionally still return their existing data shapes (`dayRecordType`, `dataTimeEntryType`, `dataGoalStatusType`, etc. in `shared/types/`) rather than PascalCase view models, to avoid churning the calendar/day-view component pipelines. New reads should prefer service/view models.

### LS Layerbase

Some plumbing comes from [LS Layerbase](https://github.com/seanlindell/LS-Layerbase), a Nuxt layer shared between the user's Nuxt apps (#228). It is a git dependency pinned to a release tag in `package.json` (`"ls-layerbase": "github:seanlindell/LS-Layerbase#v0.2.0"`) and extended in `nuxt.config.ts`; its `server/utils`, `shared/utils`, `app/composables` and `app/utils` are auto-imported like the app's own. To update it, change the tag, run `pnpm install`, and read the layer's `CHANGELOG.md` for every version in between. Code that runs outside Nitro (a `tsx` script, a Vitest test) imports from it by path, e.g. `ls-layerbase/server/utils/container`, and both Vitest configs inline it because it ships TypeScript source.

What the app takes from it:

- **Migrations on boot** — `defineMigrationPlugin` with `postgresMigrator` (`server/plugins/00.migrate.ts`, `shared/db/migrator.ts`). The app passes its own advisory lock id (`MIGRATION_LOCK_ID`), so instances on old and new releases still serialize. `isMigrated()` is the readiness flag.
- **Health probe** — `createLazyHealthProbe` in `server/api/health.get.ts`. The route keeps its own `{ Status: "ok" | "unavailable" }` body rather than the layer's `defineHealthHandler` body (`{ ok }`), as the layer's README describes under *Keep your own body*.
- **DI container** — `defineContainerPlugin`, `defineResolver` and `buildContainer`. The layer keeps the request's container at `event.context.layerbase.container`; always go through `resolve(event, name)`.
- **Fetch helper** — `app/composables/useApi.ts` is the layer's `useApi()` (`notifyError`, `watchFetchError`, `notifySuccess`, …, imported by path because the app's composable has the same name) plus the app's own `run(action, options)`. `app/plugins/notify.ts` turns the layer's `layerbase:notify` hook into Nuxt UI toasts. Pass `notifyError` a string (the message to show) or a thrown request error; any other `Error` shows the layer's fixed "Something went wrong" text, because its message was not written for a person.

What stays in the app, and why:

- **API keys** (`ApiKeyService`, `authorizeRequest`) — the layer's keys have no owning user, a different format and table, and are read from `Authorization: Bearer` only, while this app's keys belong to an account, are sent as the bare `Authorization` value by existing clients, and carry `read_only`/`edit` rather than route scopes. Tracked on LS Layerbase.
- **`run(action)`** — the layer's `run(url, options)` sends one request and expects an `ActionResult` body; the app's wraps any loader (several GETs) and leaves a `Success: false` answer to the page.
- **`ActionResult`** (`shared/types/view/ActionResult.ts`, `IActionResult`) — this app's refusals are 200 with `Success: false` and a typed payload, where the layer's type models a refusal as a 4xx with an `unknown` payload. Server files import the app's class explicitly, which shadows the layer's auto-imported `ActionResult`.
- **The error contract** (`defineApiHandler`/`defineActionHandler`, the typed `ApiError`s) — it would change the status codes and error bodies (`statusMessage`, `data.code`) that the web and iOS clients read.

### Directory Layout

- `app/` — Vue 3 frontend (pages, components, layouts, middleware, `app/utils/`) **and** the server-side repository/service layer under `app/utils/server/`
- `server/api/` — backend REST endpoints (thin controllers that resolve services)
- `server/plugins/` — Nitro boot plugins (`00.migrate.ts` runs migrations, `01.container.ts` attaches the DI container), both built on LS Layerbase
- `server/container.ts` — the DI registrations (`registerServices`, `AppContainer`)
- `shared/` — code shared between frontend and backend:
  - `shared/db/schema.ts` — Drizzle ORM schema (single source of truth for DB)
  - `shared/types/{repository,service,view}/` — the model layers described above
- `drizzle/` — generated SQL migration files (committed to the repo, applied at server boot)
- `test/` — the fast Vitest suite, with every repository mocked (`pnpm test`)
- `test-integration/` — the PostgreSQL-backed suite (`pnpm test:integration`); `setup/` brings the database up and down, `helpers/` holds the row factories and the direct-SQL assertions
- `e2e/` — the Playwright browser suite (`pnpm test:e2e`); `global-setup.ts` brings the database and the built app up and down, `support/` holds the fixtures, the API-assisted setup and the navigation helper; `playwright.config.ts` at the root
- `extension/` — the browser extension (WXT, Vue), a separate package; `shared/triggers/` holds the trigger rules it shares with the server
- `ios/` — the native iOS app, which also carries the Safari build of the extension and the Apple Watch app, plus the Mac app that carries it to Safari on macOS (`ios/README.md`)

### Browser extension

`extension/` is TimeHex for Chromium browsers, Firefox and Safari: the running
timer, today's goals, and triggers (rules that act on the sites you visit). The
user-facing description and the developer guide are in
`docs/browser-extension.md`. What the rest of the repository has to keep in step
with it:

- **`shared/triggers/`** — the trigger definition and its validation
  (`normalizeTriggerDefinition`). The server calls it on every write to
  `browser_triggers`, and the extension's editor calls it before saving, so it
  must import nothing outside `shared/triggers/` (the extension bundles it by
  relative path). The definition is versioned; change its shape by adding a
  version, not by reinterpreting stored rows.
- **Sign-in** — `/connect` and `/connect/done` (pages) with
  `POST /api/auth/clientauthorize` and `POST /api/auth/clienttoken`
  (`ClientAuthorizationService`): a PKCE exchange that ends in an API key named
  for the browser. Any client can use it, so keep it free of extension-only
  assumptions.
- **CORS** — `server/middleware/01.extensionCors.ts` answers extension origins
  only (`isBrowserExtensionOrigin`), on `/api` only, never with credentials;
  the CSRF check lets the same origins through. The extension holds no host
  permission in Chrome or Firefox, which is what lets it talk to any
  self-hosted server without a prompt.
- **Safari** — the iOS app and the Mac app in `ios/` copy
  `extension/.output/safari-mv3` into their extension bundles at build time,
  and `ios-ci.yml` builds it first. Safari on iOS replaces a tab when an
  address is typed into it; the tracker (`extension/lib/engine/tracker.ts`)
  reads that as one tab moving, and its tests cover it.

### MCP server (AI assistants)

`/mcp` lets an AI assistant use an account; `docs/mcp.md` has the user guide and
how it is built. When changing it:

- **Tools** are declared in `server/utils/mcpTools.ts` and implemented in
  `McpService`, over the other services. Add one per thing a person would ask
  for, not one per endpoint. Take and return codes, local times and readable
  durations, never epoch seconds. Throw `McpToolError` for what the assistant
  can put right; any other error is logged and answered generically. A tool that
  writes goes below the `permission !== "edit"` line. None deletes.
- **It has to work with every vendor's client.** ChatGPT cannot send an API
  key, so OAuth is not optional; Gemini CLI speaks a 2025 protocol, so keep the
  SDK's `legacy` serving on.
- **OAuth tokens open `/mcp` only.** `authorizeRequest` must not accept them,
  and `/mcp` must not accept a session cookie (`server/utils/mcpAuth.ts`).
  That is what lets any origin call it: the routes in `MCP_CLIENT_PATHS`
  (`requestSecurity.ts`) answer CORS and skip the CSRF check, so none of them
  may ever read the session.
- A connected app counts as an API key does: a password reset and an account
  deletion remove it (`oauthRepository.deleteAllByUserId`), a password change
  does not.
- `/mcp` and `/oauth/*` are outside `/api`, so outside `API_CHANGELOG` and the
  API contract. Renaming a tool or an input is still a break for whoever has
  one in a saved prompt.

### Database

PostgreSQL + Drizzle ORM. Connection via `DATABASE_URL` env var. Schema defined in `shared/db/schema.ts` is the source of truth.

**Migration workflow:**
1. Edit `shared/db/schema.ts`.
2. Run `pnpm db:generate` to produce a SQL migration file in `drizzle/`.
3. Commit the generated `drizzle/*.sql` and `drizzle/meta/*` files alongside the schema change.
4. Restart the dev server — `server/plugins/00.migrate.ts` applies any pending migrations on Nitro boot, through LS Layerbase's `defineMigrationPlugin` and its PostgreSQL migrator (`shared/db/migrator.ts` holds the connection and the advisory lock id). The same plugin runs on prod boot, so deploys apply migrations automatically.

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

The account security policy (#287):
- **Ending sessions.** A session cookie is sealed, not stored, so it can't be deleted from the server. Instead, `users.session_version` is stamped into the cookie (`sessionVersion`) by every sign-in handler. `assertAccountActive` and the `fetch` session hook (`server/plugins/03.sessionStanding.ts`) refuse a cookie carrying any other version, with a 401 and `data.code: "session_revoked"`.
- **A completed password reset** raises the version, deletes every API key and connected app and marks the address verified (the link proved the mailbox).
- **An in-app password change** (`POST /api/user/changePassword`) is session-only and takes the current password. It raises the version, stamps the new version into its own cookie, cancels outstanding reset links and keeps API keys.
- **Who can reset.** Unverified accounts may reset, so an address squatted at signup can be taken back.
- **The password rule.** `shared/utils/password.ts` (8–1,024 characters) applies to signup, reset and change, never to sign-in.
- **Native clients.** `POST /api/auth/apple` requires a `nonce`. It never links a provider for an API key; native clients only sign in.
- **A new sign-in handler** must stamp `sessionVersion` from the same account read that proved the credential.
- **Email changes are held (#319).** A settings save that changes the address (still behind the password or a recent sign-in) stores a request in `email_change_requests` instead of the address: one per account, a new request replacing the last, inserted inactive and activated once the confirmation mail to the new address is accepted (the save fails, saying so, when it cannot go out). The account keeps its address, verification, reset links and sign-in until `/confirmemailchange` (a button, so a mail scanner confirms nothing) moves it, verified, and ends the old address's links; sessions stay. The link lives `EMAIL_CHANGE_LIFETIME_SECONDS` (24 hours, `shared/utils/emailChange.ts`). The old address gets a notice whose `/cancelemailchange` link withdraws the change and raises the session version (API keys stay). The owner can also cancel from settings, and a completed password reset or the account's deletion removes the request. Without an email provider the change applies at once, as before (`HoldEmailChange: false`).

### Pull request review gate

Before handing a pull request to the user for review, get an independent review of the complete PR diff **from a model built by the other vendor**, and keep reviewing until a pass comes back clean. A model reviewing its own work shares the blind spots that produced it, so the reviewer always comes from across the aisle — and on this repository one pass has rarely been enough (three to seven passes is normal; each fix tends to open the next question).

The procedure is the **`review-loop` skill** (`/review-loop` in Claude Code, `$review-loop` in Codex; see *Skills* below). In short:

- **Anthropic models** (Claude Code, Claude Opus/Sonnet/Haiku, Claude inside Jean) request the review from the **newest Sol-class Codex model**, whichever version that is when the review runs: `codex review -c model="<newest Sol slug>" --base <sha>`. No version is named here on purpose. Take the slug from the live catalog (`codex debug models`), not from `~/.codex/models_cache.json`, which can be out of date. The binary is at `~/.local/bin/codex` on this machine (or `codex` on `PATH`); a pass takes roughly 10–18 minutes, longer than the Bash tool cap, so run it detached and poll its log.
- **OpenAI models** (Codex, GPT) request the review from **Claude Opus 5** — `claude -p --model claude-opus-5 --permission-mode plan`, or the newest available Opus model if that exact version is unavailable.
- `<sha>` is `git merge-base HEAD origin/main` after `git fetch origin main`, **never** `main`: local `main` has been behind the branch's real base before, and a review against it reports other people's work as yours.

Whoever reviews, verify every finding against the code before acting on it — a review comment is a hypothesis about the code, not a fact about it. Address every well-supported finding, rerun `pnpm lint`, `pnpm typecheck`, and `pnpm test`, commit, and run the next pass with the same reviewer; stop only when a pass has no findings or only findings you have already disagreed with and recorded. If a finding should not be implemented because it misreads the code, conflicts with project requirements, or introduces a worse tradeoff, record the reason and surface the disagreement to the user for a decision rather than dropping it silently. Then make sure CI passes on the reviewed commit (see *Running CI*). Record the review outcome — which model reviewed, how many passes, and the disposition of every finding — in the PR description or a PR comment so the gate is auditable.

### Skills

The skills this repository relies on are **machine-level**, not checked in: they live in `~/.claude/skills/<name>/SKILL.md` (Claude Code reads that path) and are exposed to Codex through symlinks in `~/.codex/skills/<name>`, the same way as the `host-dev` skill. Edit the canonical file under `~/.claude/skills/`, never the symlink. Both work in any repository and read what is project-specific (checks, layering rules, labels) from that repository's `CLAUDE.md`. If they are missing on a machine, ask the user for them; nothing in `.claude/` is tracked here.

- **`review-loop`** — performs the pull request review gate above as a loop until clean, keeping a ledger in `.ai/review-loop.md` and producing the final findings/dispositions report.
- **`work-finder`** — read-only backlog triage: lists every unblocked quick win and recommends two or three high-benefit bigger issues, scoring bug disruption, end-user value and how many issues each one unblocks. It checks `main`, merged PRs and other worktrees first, because open issues here are often already fixed.

### License and contributions

The code is Apache-2.0, copyright Lindell Solutions LLC (`LICENSE`, `NOTICE`);
the name and logo are not covered (`TRADEMARK.md`). `LICENSE` stays the
unmodified standard text, so GitHub recognizes it. A dependency or a bundled
asset has to be compatible with that license. Outside contributors sign off
their commits (`CONTRIBUTING.md`). Never add a `Signed-off-by` line on
somebody's behalf: it is a statement only that person can make.

### Environment Variables

Only `DATABASE_URL` and `NUXT_SESSION_PASSWORD` are required. Every integration
below is optional and degrades when unset rather than erroring — see *Optional
integrations* after the table. Database timeouts accept positive integers up to
2147483647 and use their defaults for missing or invalid values.

| Variable | Purpose |
|---|---|
| `DATABASE_URL` | PostgreSQL connection string (required) |
| `TIMEHEX_DB_CONNECT_TIMEOUT_MS` | Time to acquire a pooled PostgreSQL connection or establish a migration connection in milliseconds. Defaults to 5000 |
| `TIMEHEX_DB_IDLE_TRANSACTION_TIMEOUT_MS` | Time PostgreSQL lets a pooled session sit idle inside an open transaction in milliseconds. Defaults to 60000 |
| `NUXT_SESSION_PASSWORD` | Session encryption key (required). A production server refuses to boot when it is missing, under 32 characters, the `.env.example` placeholder, has fewer than 8 distinct characters or is one short sequence repeated (`server/utils/sessionSecret.ts`). It checks the value nuxt-auth-utils will use: `NUXT_SESSION_PASSWORD` whenever it is set, even empty, and the runtime config only when it is unset; `nuxt dev` only warns |
| `RESEND_API_KEY` | Transactional email |
| `APP_URL` | Public address of this instance, used for the links in emails. Defaults to `https://timehex.net` (`https://localhost:3000` in development). Set to anything but an absolute http(s) URL, email counts as unconfigured |
| `EMAIL_FROM` | Sender of every email, on a domain the Resend account owns. Defaults to `TimeHex <timehex@notifications.timehex.net>` |
| `SIGNUPS_ENABLED` | Set to `"true"` to allow self-serve signups; any other value (or unset) disables them. An instance with no account accepts the first signup regardless (`areSignupsOpen`, `server/utils/signups.ts`), so a fresh database never needs it |
| `TRUSTED_PROXIES` | Comma-separated proxy IPs/CIDRs/presets (`loopback`, `linklocal`, `uniquelocal`, `private`) whose `X-Forwarded-For` is believed for client-IP resolution, or `*`/`all` to trust the single nearest hop (a sole-ingress load balancer of unknown IP). Unset ⇒ only the socket peer is trusted (safe for a direct deployment) |
| `TRUSTED_PROXY_HEADER` | Header carrying the client IP; defaults to `x-forwarded-for`. Set to a single-value provider header (`cf-connecting-ip`, `x-real-ip`) behind such a proxy; honoured only when the peer is trusted |
| `NUXT_PUBLIC_MARKETING_PAGES` | Set to `"true"` to show the landing page and `/pricing`; any other value (or unset) hides them. See *Landing and pricing pages* |
| `INVITATION_CODE` | Signup invitation code (invitation gating is currently commented out) |
| `NUXT_PUBLIC_TURNSTILE_SITE_KEY` / `NUXT_TURNSTILE_SECRET_KEY` | Cloudflare CAPTCHA |
| `NUXT_OAUTH_GOOGLE_CLIENT_ID` / `NUXT_OAUTH_GOOGLE_CLIENT_SECRET` | Google OAuth |
| `APPLE_CLIENT_IDS` | Comma-separated audiences accepted for Sign in with Apple identity tokens posted by native clients (the iOS bundle ID, e.g. `net.timehex.app`). Revoking those sign-ins also needs the Apple signing key below |
| `NUXT_OAUTH_APPLE_TEAM_ID` / `NUXT_OAUTH_APPLE_KEY_ID` / `NUXT_OAUTH_APPLE_PRIVATE_KEY` / `NUXT_OAUTH_APPLE_CLIENT_ID` / `NUXT_OAUTH_APPLE_REDIRECT_URL` | Web Sign in with Apple (nuxt-auth-utils): Services ID as client ID, `.p8` key contents, and the absolute `https://…/api/auth/appleweb` redirect URL |
| `PADDLE_WEBHOOK_SECRET` | Paddle Billing webhook secret (`pdl_ntfset_…`). Enables `POST /api/billing/webhook`, which keeps `users.subscription_status` / `paid_through` in step with the hosted plan; unset, the endpoint answers 404 and every account reads as never subscribed |
| `PADDLE_API_KEY` | Paddle API key (`pdl_live_apikey_…`, or `pdl_sdbx_apikey_…` for the sandbox; the prefix picks the API). Enables the customer portal and the check with Paddle before an account is deleted. Needs `PADDLE_WEBHOOK_SECRET` |
| `PADDLE_CLIENT_TOKEN` / `PADDLE_PRICE_ID` | Paddle.js client-side token (`live_…` / `test_…`, public by design) and the hosted plan's price (`pri_…`). With both, the API key and the webhook secret set, subscriptions are open: `/pricing` and the settings page offer them |

### Optional integrations

`server/utils/integrations.ts` is the single place that decides whether an
optional integration is configured (`isEmailDeliveryConfigured`,
`isGoogleOAuthConfigured`, `isAppleWebOAuthConfigured`, `isTurnstileConfigured`,
`isBillingConfigured`, plus `verifyTurnstileIfConfigured`). It lives in
`server/utils` so Nitro auto-imports it and none of it reaches the browser. Use
those helpers instead of reading the environment variables directly, and extend
them when a new optional integration is added.

- **Email (`RESEND_API_KEY`)** — endpoints check `isEmailDeliveryConfigured()`
  and return an `ActionResult` explaining that email isn't configured; the two
  mail services also guard internally, because Resend's constructor throws
  without a key. Signup still succeeds, leaving the account unverified.
  `shared/server/emailConfig.ts` reads the key, `APP_URL` and `EMAIL_FROM` for
  both; build an emailed link from its `getAppUrl()` and send from
  `getEmailFrom()`, never a literal address. `server/plugins/04.emailConfig.ts`
  warns at boot when only one of the two is set or `APP_URL` is unusable.
- **Turnstile** — treated as configured only when *both* keys are present.
  Endpoints call `verifyTurnstileIfConfigured()`, which passes when it isn't,
  so the forms stay submittable. Turnstile is an advisory filter; the rate
  limits are the boundary.
- **Google / Apple** — `GET /api/auth/providers` (public, `AuthProvidersView`)
  reports which integrations this instance has, and the frontend's
  `useAuthProviders()` hides the buttons and email-driven controls accordingly.
  Unlink buttons stay visible for already-linked accounts.
- **Revoking Sign in with Apple** — deleting an account, or unlinking Apple,
  revokes its Apple refresh tokens (`AppleTokenService`), as Apple asks of
  apps (TN3194). A token comes from the authorization code: the web callback
  exchanges one anyway, and the iOS app posts `authorizationCode` to
  `/api/auth/apple`. It is stored in `apple_refresh_tokens`, one per account
  and Apple client (bundle ID or Services ID), encrypted with a key derived
  from `NUXT_SESSION_PASSWORD` (`sealedSecret.ts`), and used for nothing else.
  It needs only the signing key (`NUXT_OAUTH_APPLE_TEAM_ID`, `_KEY_ID`,
  `_PRIVATE_KEY`; `appleSigningKeyFromEnv()`), which has to belong to the
  app's primary App ID with the web Services ID grouped under it. Three rules:
  nothing about it may fail a sign-in or a deletion; the revocation runs after
  the deletion has committed; and whatever clears `users.apple_id` deletes the
  account's tokens in the same transaction, under `lockUserAuthTokens`. When a
  linked account had no usable token (it last signed in before this existed,
  the server has no key, the session password changed, or Apple refused),
  `deleteAccount` still succeeds and its `ResponseObject` tells the person how
  to remove TimeHex from their Apple Account.
- **Billing (`PADDLE_WEBHOOK_SECRET`)** — `isBillingConfigured()` gates the
  webhook endpoint; `PaddleBillingService` (behind `IBillingService`,
  registered as `billingService`) verifies the `Paddle-Signature` header
  itself and applies only events newer than the account's
  `subscription_updated_at`, so duplicates and out-of-order deliveries are
  no-ops; `paid_through` only ever moves later; an account tracks one
  subscription, and another takes it over only when the provider created it
  later. A subscription stays with the account that tracks it (unique index).
  With the secret unset every account reads as never subscribed, whatever a
  webhook stored earlier. The checkout links a subscription to an account through
  `custom_data.user_id`.
- **Checkout and portal (#133)** (`PADDLE_API_KEY`, `PADDLE_CLIENT_TOKEN`,
  `PADDLE_PRICE_ID`, read only in `app/utils/server/paddleConfig.ts`) —
  `GET /api/billing/config` (public, `useBillingConfig()`) tells the pages what
  this instance offers; `CheckoutOpen` needs all four Paddle variables from one
  environment, and no page may say subscriptions are open without it. The API
  key alone turns on the portal and the check at deletion. `PaddleApiService`
  holds the HTTP calls and no rules; `PaddleBillingService` has the rules.
  - `openCheckout` makes the transaction on the server, so the browser can't
    choose its `custom_data.user_id`. It refuses any subscription that is not
    canceled, stored or at Paddle (wider than `isStillBilling()`, since one
    that is set to cancel or paused can be resumed in the portal), and an
    endless comp. An account has one payable transaction at a time
    (`users.billing_checkout_transaction_id`); asking again returns it.
  - Paddle keeps one customer per email address, and a portal shows that
    customer's invoices and payment methods. So an account claims its customer
    (`users.billing_checkout_customer_id`, unique) only with a verified
    address, and the portal opens for that one, **never** for
    `billing_customer_id`, which is whoever the payment was made as.
  - `/checkout` is the only page that runs Paddle.js, and is reached and left
    by full page loads. It is also Paddle's default payment link.
  - `UserService.deleteAccount` asks `clearForDeletion()`, which asks Paddle
    about the account's customers, its tracked subscription and its last
    transaction, cancels a checkout that could still be paid, and refuses
    while anything will charge again (`AccountStillSubscribedError`). When
    Paddle can't confirm, nothing is deleted
    (`AccountBillingUnconfirmedError`), and that includes an account with a
    stored checkout while the API key is unset. An account Paddle can't know is never
    held up, and `isClearanceCurrent()` repeats the comparison under the row
    lock. Paddle API keys expire (90 days by default): with an expired one,
    buyers can't delete their accounts.
- **Complimentary plans (#135)** — an account the hosted plan never bills. A
  comp lives in its own `users.complimentary_since` / `_until` / `_reason`
  columns (a check constraint keeps them consistent), which no webhook
  writes, so the provider can neither grant nor remove one; a fake
  far-future `paid_through` was rejected because the webhook owns that
  column. `until` null means it never ends. **`billingService.isEntitled()`
  is the one answer for "may this account use the hosted plan"** — true when
  billing is off, under an active comp, or when the subscription is
  trialing/active/past due or paid up to a later instant — and
  `GET /api/billing/subscription` carries it as `Entitled` (plus
  `Complimentary`, `ComplimentaryUntil`) for the web and iOS clients. Gate the
  lapsed-plan rules (#134) on it, never on `Status` or `PaidThrough`. A comp
  never makes an account billed, so `isStillBilling()` ignores it: a comped
  account with no subscription can be deleted, while one whose own
  subscription is still charged cannot. Migration `0022` grandfathered every
  account that existed when it deployed; `pnpm billing:comp grandfather`
  repeats that for accounts created since and **must be run on the hosted
  database the day checkout (#133) opens**. Single comps:
  `pnpm billing:comp grant --email <a> --reason <text> [--until <date>]`,
  `revoke`, `show` — a `tsx` script over the app's own container, so it runs
  from a checkout with `DATABASE_URL` pointed at the target (the runtime
  image has no source); it warns when the account still has a subscription
  the provider will charge, which a comp does not cancel.

**Client IP** — resolve it with `getClientIp(event)` (`server/utils/clientIp.ts`,
auto-imported), **never** `getRequestIP`, anywhere it feeds a rate limit or the
security log. It believes `X-Forwarded-For` (or a `TRUSTED_PROXY_HEADER`) only
when the direct peer is in `TRUSTED_PROXIES`, and otherwise uses the socket peer,
so a direct client cannot choose its own rate-limit identity. It normalizes
IPv4/IPv6 (collapsing `::ffff:` forms) and returns `"unknown"` when it can't tell.
A `TRUSTED_PROXY_HEADER` holding several addresses resolves to its right-most
one, the one the trusted proxy wrote (#286).

**Rate-limit keys** — pass `RateLimitService.consume` the plain value and let
it shape the stored key (#286): an IP key counts per address, an IPv6 one per
/64; email keys, and any key over 64 characters, are stored as a SHA-256
digest so they never overflow `rate_limits.key`; an `*EmailIp` limit counts the
email per the `sourceIp` you pass. Password sign-in is limited per email *and*
address, with a looser per-email backstop, so nobody can lock an owner out by
spending their budget. Exactly one limiter sweeps expired `rate_limits` rows.

**One-time tokens** (password reset, email verification, account deletion,
and both tokens of a pending email change)
are stored as the SHA-256 digest of the token (`hashOneTimeToken`), never the
token. The token repositories hash at their boundary, so services pass and
email the token itself; a test that inserts a token row directly inserts
`hashOneTimeToken(token)`. Migration 0035 rewrote the rows that existed, so
links sent before it kept working.
