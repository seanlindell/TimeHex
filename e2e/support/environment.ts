import { spawn, type ChildProcess } from "node:child_process";
import { randomBytes } from "node:crypto";
import { createWriteStream, existsSync } from "node:fs";
import { mkdir, readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { findFreePort } from "../../test-integration/setup/cluster";

/**
 * The application under test: the production build, started on a free port
 * against the run's database, with every optional integration switched off.
 */
export interface AppServer {
	/** Where the browser goes. */
	baseUrl: string;
	/** The server's stdout and stderr, for when a request fails for no visible reason. */
	logFile: string;
	/** Stops the server, waiting for it to exit. */
	stop: () => Promise<void>;
}

/** What `nuxt build` leaves behind; `pnpm test:e2e` builds it first. */
const SERVER_ENTRY = resolve(".output/server/index.mjs");

/** How long a cold boot may take, migrations from an empty database included. */
const READY_TIMEOUT_MS = 90_000;

/**
 * The environment the server starts with, built or dev.
 *
 * Every optional integration is set to the empty string rather than left
 * alone: `shared/db/index.ts` loads dotenv, which fills in any variable that is
 * *unset* from the developer's `.env`, and a Turnstile or Resend key arriving
 * that way would make the CAPTCHA real or send mail. dotenv never overwrites a
 * variable that exists, and every `is*Configured()` check treats empty as
 * unconfigured, so empty is the way to say "off" that survives `.env`. Under
 * `nuxt dev` the empty Turnstile keys also override the always-pass test keys
 * `@nuxtjs/turnstile` writes into the runtime config, so signup needs no
 * round trip to Cloudflare there either.
 */
function appEnvironment(databaseUrl: string): NodeJS.ProcessEnv {
	return {
		...process.env,
		// The app does its date maths in the account's zone; the process zone is
		// pinned anyway so nothing can depend on the host clock by accident.
		TZ: "UTC",
		// The browser runs in en-US (both Playwright configs) and the server
		// formats dates in the process's locale, so the server is pinned to
		// match: a heading in the host's language on the server only would be a
		// hydration mismatch, which the dev-server check fails on. Node's ICU
		// follows whichever of these the host set, so all three are set.
		LANG: "en_US.UTF-8",
		LC_ALL: "en_US.UTF-8",
		LC_MESSAGES: "en_US.UTF-8",
		DATABASE_URL: databaseUrl,
		NUXT_SESSION_PASSWORD: randomBytes(32).toString("hex"),
		SIGNUPS_ENABLED: "true",
		// Off by default; on here, so that the landing and pricing pages are
		// covered. landing.spec.ts switches it off to cover the short home page.
		NUXT_PUBLIC_MARKETING_PAGES: "true",
		// Loopback is trusted so that each test worker can present its own
		// client IP in `X-Forwarded-For` and get its own rate-limit budget.
		TRUSTED_PROXIES: "loopback",
		TRUSTED_PROXY_HEADER: "",
		RESEND_API_KEY: "",
		APP_URL: "",
		EMAIL_FROM: "",
		INVITATION_CODE: "",
		NUXT_PUBLIC_TURNSTILE_SITE_KEY: "",
		NUXT_TURNSTILE_SECRET_KEY: "",
		NUXT_OAUTH_GOOGLE_CLIENT_ID: "",
		NUXT_OAUTH_GOOGLE_CLIENT_SECRET: "",
		APPLE_CLIENT_IDS: "",
		PADDLE_WEBHOOK_SECRET: "",
		PADDLE_API_KEY: "",
		PADDLE_CLIENT_TOKEN: "",
		PADDLE_PRICE_ID: "",
		NUXT_OAUTH_APPLE_TEAM_ID: "",
		NUXT_OAUTH_APPLE_KEY_ID: "",
		NUXT_OAUTH_APPLE_PRIVATE_KEY: "",
		NUXT_OAUTH_APPLE_CLIENT_ID: "",
		NUXT_OAUTH_APPLE_REDIRECT_URL: "",
	};
}

/** The built server's environment: production mode, on the port it was given. */
function serverEnvironment(databaseUrl: string, port: number): NodeJS.ProcessEnv {
	return {
		...appEnvironment(databaseUrl),
		NODE_ENV: "production",
		NITRO_HOST: "127.0.0.1",
		NITRO_PORT: String(port),
	};
}

async function logTail(logFile: string, lines = 40): Promise<string> {
	const content = await readFile(logFile, "utf8").catch(() => "");
	return content.split("\n").slice(-lines).join("\n");
}

/**
 * Waits for the health probe to confirm migrations and database readiness.
 * Then `Enabled: true` on the signup probe checks that `SIGNUPS_ENABLED` reached the process,
 * without which no test can create an account.
 */
async function waitUntilReady(baseUrl: string, child: ChildProcess, logFile: string): Promise<void> {
	const deadline = Date.now() + READY_TIMEOUT_MS;

	while (Date.now() < deadline) {
		if (child.exitCode != null) {
			throw new Error(
				`[e2e] The app server exited with code ${child.exitCode} before it was ready. Tail of ${logFile}:\n${await logTail(logFile)}`,
			);
		}

		try {
			const health = await fetch(`${baseUrl}/api/health`, { signal: AbortSignal.timeout(4000) });
			const response = health.ok
				? await fetch(`${baseUrl}/api/auth/signup`, { signal: AbortSignal.timeout(4000) })
				: null;
			if (response?.ok) {
				const body = (await response.json()) as { Enabled?: boolean };
				if (body.Enabled === true) {
					return;
				}
				throw new Error("[e2e] The app server is up but reports signups disabled; SIGNUPS_ENABLED did not reach it.");
			}
		} catch (error) {
			if (error instanceof Error && error.message.startsWith("[e2e]")) {
				throw error;
			}
			// Not listening or ready yet.
		}

		await sleep(250);
	}

	throw new Error(`[e2e] The app server did not become ready within ${READY_TIMEOUT_MS / 1000}s. Tail of ${logFile}:\n${await logTail(logFile)}`);
}

function stopProcess(child: ChildProcess): Promise<void> {
	return new Promise((resolveExit) => {
		if (child.exitCode != null || child.signalCode != null) {
			resolveExit();
			return;
		}

		const forceKill = setTimeout(() => child.kill("SIGKILL"), 5_000);
		child.once("exit", () => {
			clearTimeout(forceKill);
			resolveExit();
		});
		child.kill("SIGTERM");
	});
}

/**
 * Starts the built server on a port the OS just said was free.
 *
 * Unlike `nuxt dev`, the built server fails when its port is taken rather than
 * quietly moving to the next one, so a lost race shows up as an early exit and
 * the next attempt asks for a fresh port.
 */
export async function startAppServer(options: { databaseUrl: string; logFile: string }): Promise<AppServer> {
	if (!existsSync(SERVER_ENTRY)) {
		throw new Error(
			`[e2e] ${SERVER_ENTRY} does not exist. The browser suite runs the production build; run \`pnpm build\` first, or \`pnpm test:e2e\`, which builds and then tests.`,
		);
	}

	await mkdir(dirname(options.logFile), { recursive: true });

	let lastFailure: unknown;

	for (let attempt = 1; attempt <= 3; attempt++) {
		const port = await findFreePort();
		// `localhost` rather than the loopback address: Chromium accepts the
		// session cookie's `Secure` flag over plain http only for that name.
		const baseUrl = `http://localhost:${port}`;
		const log = createWriteStream(options.logFile, { flags: "a" });

		const child = spawn(process.execPath, [SERVER_ENTRY], {
			cwd: process.cwd(),
			env: serverEnvironment(options.databaseUrl, port),
			stdio: ["ignore", "pipe", "pipe"],
		});
		child.stdout?.pipe(log, { end: false });
		child.stderr?.pipe(log, { end: false });

		try {
			await waitUntilReady(baseUrl, child, options.logFile);
		} catch (error) {
			lastFailure = error;
			await stopProcess(child);
			log.end();
			// Only a port race is worth another go; anything else will repeat.
			const tail = await logTail(options.logFile, 20);
			if (!/EADDRINUSE|address already in use/i.test(tail)) {
				throw error;
			}
			continue;
		}

		return {
			baseUrl,
			logFile: options.logFile,
			stop: async () => {
				await stopProcess(child);
				log.end();
			},
		};
	}

	throw new Error("[e2e] Could not find a free port for the app server after 3 attempts.", { cause: lastFailure });
}

/** `nuxt dev`, which Vite serves unbundled; see `startDevServer`. */
const NUXT_CLI = resolve("node_modules/nuxt/bin/nuxt.mjs");

/** How long `nuxt dev` may take to print its address. */
const DEV_BANNER_TIMEOUT_MS = 120_000;

/** Terminal colours and cursor codes, which the dev banner is full of. */
// eslint-disable-next-line no-control-regex
const ANSI = /\u001B\[[0-9;?]*[A-Za-z]/g;

/**
 * Starts `nuxt dev` against the run's database, for the dev-server check
 * (`pnpm test:dev`, playwright.dev.config.ts).
 *
 * The production build never pre-bundles dependencies, so a dependency tree
 * that only breaks Vite's dev pre-bundling passes every other suite while
 * `pnpm dev` serves pages that never hydrate; a lockfile holding `@tiptap/core`
 * at an older version than the extensions that import from it did exactly
 * that. Only the dev server itself can show it.
 *
 * `nuxt dev --port` does not fail when the port is taken; it quietly serves on
 * the next one. So the port asked for is only a hint, and the address the
 * tests use is the one the startup banner prints. The CLI forks a worker, so
 * it runs in its own process group and `stop` signals the whole group.
 *
 * It runs in this checkout and writes `.nuxt/` and Vite's dependency cache
 * like `pnpm dev` does, so stop your own dev server in the same worktree
 * before running it.
 */
export async function startDevServer(options: { databaseUrl: string; logFile: string }): Promise<AppServer> {
	if (!existsSync(NUXT_CLI)) {
		throw new Error(`[e2e] ${NUXT_CLI} does not exist; run \`pnpm install\` first.`);
	}

	await mkdir(dirname(options.logFile), { recursive: true });
	const log = createWriteStream(options.logFile, { flags: "a" });

	const child = spawn(process.execPath, [NUXT_CLI, "dev", "--port", String(await findFreePort())], {
		cwd: process.cwd(),
		env: { ...appEnvironment(options.databaseUrl), NUXT_TELEMETRY_DISABLED: "1" },
		stdio: ["ignore", "pipe", "pipe"],
		detached: true,
	});

	const stop = async () => {
		await stopProcessGroup(child);
		log.end();
	};

	let output = "";
	const banner = new Promise<string>((resolveBanner, rejectBanner) => {
		const timer = setTimeout(
			() => rejectBanner(new Error(`[e2e] nuxt dev printed no address within ${DEV_BANNER_TIMEOUT_MS / 1000}s.`)),
			DEV_BANNER_TIMEOUT_MS,
		);
		const read = (chunk: Buffer) => {
			output += chunk.toString().replace(ANSI, "");
			const address = /Local:\s+(http:\/\/localhost:\d+)\//.exec(output)?.[1];
			if (address != null) {
				clearTimeout(timer);
				resolveBanner(address);
			}
		};
		child.stdout?.on("data", read);
		child.stderr?.on("data", read);
		child.once("exit", (code) => {
			clearTimeout(timer);
			rejectBanner(new Error(`[e2e] nuxt dev exited with code ${code} before printing its address.`));
		});
	});
	child.stdout?.pipe(log, { end: false });
	child.stderr?.pipe(log, { end: false });

	let baseUrl: string;
	try {
		baseUrl = await banner;
	} catch (error) {
		await stop();
		throw new Error(`${(error as Error).message} Tail of ${options.logFile}:\n${await logTail(options.logFile)}`, { cause: error });
	}

	try {
		await waitUntilReady(baseUrl, child, options.logFile);
	} catch (error) {
		await stop();
		throw error;
	}

	return { baseUrl, logFile: options.logFile, stop };
}

/** Like `stopProcess`, for a child started with `detached: true`: signals its whole process group. */
function stopProcessGroup(child: ChildProcess): Promise<void> {
	return new Promise((resolveExit) => {
		if (child.pid == null || child.exitCode != null || child.signalCode != null) {
			resolveExit();
			return;
		}

		const signalGroup = (signal: NodeJS.Signals) => {
			try {
				process.kill(-child.pid!, signal);
			} catch {
				// The group is already gone.
			}
		};

		const forceKill = setTimeout(() => signalGroup("SIGKILL"), 5_000);
		child.once("exit", () => {
			clearTimeout(forceKill);
			// The CLI's worker can outlive the parent for a moment; make sure it goes.
			signalGroup("SIGKILL");
			resolveExit();
		});
		signalGroup("SIGTERM");
	});
}
