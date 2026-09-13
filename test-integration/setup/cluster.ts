import { execFile, spawnSync } from "node:child_process";
import { createServer } from "node:net";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

const run = promisify(execFile);

/**
 * A PostgreSQL server the integration suite may use. Either one this process
 * started (a throwaway cluster in a temp directory) or one someone else is
 * running, named by `TIMEHEX_TEST_POSTGRES_URL`.
 */
export interface PostgresServer {
	/** libpq URL of the `postgres` maintenance database on this server. */
	adminUrl: string;
	/** How the server came to be, for the diagnostics banner. */
	description: string;
	/** The server's own log, when this process started it. */
	logFile: string | null;
	/** Shuts the server down and removes its data directory. A no-op for a borrowed server. */
	stop: () => Promise<void>;
}

/** The environment variable that points the suite at an existing server. */
export const EXTERNAL_SERVER_VARIABLE = "TIMEHEX_TEST_POSTGRES_URL";

/** The environment variable that names the `bin` directory to take `initdb`/`pg_ctl` from. */
export const SERVER_BIN_VARIABLE = "TIMEHEX_TEST_POSTGRES_BIN";

/**
 * The major version production runs. Testing on a different one is testing a
 * different set of range, locale and planner behaviours than the ones the app
 * will actually meet, so the suite goes looking for this version before it
 * settles for whatever is on PATH, and says so when it has to settle.
 *
 * Keep this, the `postgres:` image in `.github/workflows/ci.yml`, and the
 * deployment in step.
 */
export const PRODUCTION_POSTGRES_MAJOR = 17;

/**
 * Ports are asked for one at a time, so two attempts in a row cannot pick the
 * same one. Shared with the browser suite, which starts an app server the same
 * way this file starts a database server.
 */
export async function findFreePort(): Promise<number> {
	return await new Promise((resolve, reject) => {
		const probe = createServer();
		probe.unref();
		probe.on("error", reject);
		probe.listen(0, "127.0.0.1", () => {
			const address = probe.address();
			if (address == null || typeof address === "string") {
				probe.close(() => reject(new Error("The OS did not hand back a TCP port.")));
				return;
			}
			probe.close(() => resolve(address.port));
		});
	});
}

/** A runnable `initdb`/`pg_ctl` pair, and which PostgreSQL they came from. */
interface ServerBinaries {
	initdb: string;
	pgCtl: string;
	major: number;
}

/** The major version out of `initdb (PostgreSQL) 17.7 (Postgres.app)`, or null if it cannot be read. */
function majorVersionOf(initdbPath: string): number | null {
	const probe = spawnSync(initdbPath, ["--version"], { encoding: "utf8" });

	if (probe.error != null || probe.status !== 0) return null;

	const major = /\bPostgreSQL\)?\s+(\d+)/.exec(probe.stdout ?? "")?.[1];

	return major == null ? null : Number(major);
}

/**
 * `initdb` and `pg_ctl` from a given `bin` directory, or from PATH when
 * `directory` is null. They ship with the server rather than the client, so a
 * machine can have `psql` and still not be able to start one of these.
 */
function binariesIn(directory: string | null): ServerBinaries | null {
	const initdb = directory == null ? "initdb" : join(directory, "initdb");
	const pgCtl = directory == null ? "pg_ctl" : join(directory, "pg_ctl");

	const major = majorVersionOf(initdb);
	if (major == null) return null;

	const pgCtlProbe = spawnSync(pgCtl, ["--version"], { stdio: "ignore" });
	if (pgCtlProbe.error != null || pgCtlProbe.status !== 0) return null;

	return { initdb, pgCtl, major };
}

/**
 * The server binaries to build the throwaway cluster with, preferring the
 * version production runs.
 *
 * `TIMEHEX_TEST_POSTGRES_BIN` wins, for a machine that keeps its PostgreSQL
 * somewhere unusual. Otherwise Postgres.app's per-version directory is checked
 * — it installs every major side by side, so the right one is often already
 * there even when a different one is on PATH — and PATH is the fallback.
 */
function findServerBinaries(): ServerBinaries | null {
	const named = process.env[SERVER_BIN_VARIABLE];

	if (named != null && named !== "") {
		return binariesIn(named);
	}

	const preferred = binariesIn(`/Applications/Postgres.app/Contents/Versions/${PRODUCTION_POSTGRES_MAJOR}/bin`);

	if (preferred != null && preferred.major === PRODUCTION_POSTGRES_MAJOR) return preferred;

	return binariesIn(null);
}

/**
 * Starts a throwaway cluster in a temp directory, on a port the OS just told us
 * was free.
 *
 * Durability is turned off across the board: the whole cluster is deleted when
 * the run ends, so there is nothing for a crash to protect and fsync is pure
 * cost. Every other setting is left at its default, because the point of the
 * suite is to run against the same PostgreSQL behaviour production has.
 */
async function startOwnCluster(): Promise<PostgresServer> {
	const binaries = findServerBinaries();

	if (binaries == null) {
		throw new Error(
			`No PostgreSQL server to test against: \`initdb\`/\`pg_ctl\` are not on PATH, and ${EXTERNAL_SERVER_VARIABLE} is not set.\n` +
				`Either install PostgreSQL ${PRODUCTION_POSTGRES_MAJOR} (macOS: Postgres.app, whose binaries live in ` +
				`/Applications/Postgres.app/Contents/Versions/${PRODUCTION_POSTGRES_MAJOR}/bin), name the directory holding them:\n` +
				`  ${SERVER_BIN_VARIABLE}=/path/to/postgresql/bin pnpm test:integration\n` +
				`or point the suite at a server you already have:\n` +
				`  ${EXTERNAL_SERVER_VARIABLE}=postgres://user@host:port/postgres pnpm test:integration`,
		);
	}

	const root = await mkdtemp(join(tmpdir(), "timehex-integration-"));
	const dataDirectory = join(root, "data");
	const logFile = join(root, "postgres.log");

	try {
		await run(binaries.initdb, [
			"--pgdata",
			dataDirectory,
			"--username",
			"postgres",
			"--auth",
			"trust",
			"--encoding",
			"UTF8",
			"--no-sync",
		]);
	} catch (error) {
		// `initdb` fails for reasons that have nothing to do with this suite —
		// locale, permissions, a full disk — and every one of them would
		// otherwise leave a half-built cluster in the temp directory, once per
		// attempt, with no `stop()` in existence yet to clear it.
		await rm(root, { recursive: true, force: true });
		throw error;
	}

	// Retried because a port that was free a moment ago can be taken by
	// something else before the server binds it — several agents share this
	// machine, so that race is not theoretical.
	let lastFailure: unknown = null;

	for (let attempt = 0; attempt < 5; attempt++) {
		const port = await findFreePort();

		try {
			await run(binaries.pgCtl, [
				"--pgdata",
				dataDirectory,
				"--log",
				logFile,
				"--wait",
				"--options",
				[
					`-p ${port}`,
					"-c listen_addresses=127.0.0.1",
					// No Unix socket: the directory path can exceed the 103-byte
					// limit on macOS, and nothing here connects over one anyway.
					"-k ''",
					"-c fsync=off",
					"-c full_page_writes=off",
					"-c synchronous_commit=off",
				].join(" "),
				"start",
			]);

			return {
				adminUrl: `postgres://postgres@127.0.0.1:${port}/postgres`,
				description: `throwaway cluster on port ${port} (${dataDirectory})`,
				logFile,
				stop: async () => {
					await run(binaries.pgCtl, ["--pgdata", dataDirectory, "--mode", "immediate", "--wait", "stop"]).catch(
						() => undefined,
					);
					await rm(root, { recursive: true, force: true });
				},
			};
		} catch (error) {
			lastFailure = error;
			const log = await readFile(logFile, "utf8").catch(() => "");
			if (!log.includes("could not bind") && !log.includes("Address already in use")) break;
		}
	}

	const log = await readFile(logFile, "utf8").catch(() => "(no log was written)");
	await rm(root, { recursive: true, force: true });

	throw new Error(`Could not start a PostgreSQL server for the integration suite.\n${log}`, {
		cause: lastFailure,
	});
}

/**
 * The server the suite will run against. An existing one when
 * `TIMEHEX_TEST_POSTGRES_URL` names it (how CI passes in its service
 * container), otherwise a throwaway cluster of our own — never the machine's
 * shared development server, and never a fixed port.
 */
export async function startPostgresServer(): Promise<PostgresServer> {
	const external = process.env[EXTERNAL_SERVER_VARIABLE];

	if (external != null && external !== "") {
		return {
			adminUrl: external,
			description: `server named by ${EXTERNAL_SERVER_VARIABLE}`,
			logFile: null,
			stop: async () => undefined,
		};
	}

	return await startOwnCluster();
}
