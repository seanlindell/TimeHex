import { randomBytes } from "node:crypto";
import pg from "pg";
import type { TestProject } from "vitest/node";
import { PRODUCTION_POSTGRES_MAJOR, SERVER_BIN_VARIABLE, startPostgresServer } from "./cluster";

/**
 * Brings up the database the whole integration run shares, and takes it down
 * again afterwards.
 *
 * The suite never touches a database anybody else is using. It creates one of
 * its own with a name nothing else will pick, applies the real migration chain
 * to it from empty, and drops it at the end — on a passing run and a failing
 * one alike, because a suite that only cleans up when it succeeds leaves its
 * mess exactly when someone is least likely to notice.
 */

declare module "vitest" {
	interface ProvidedContext {
		/** Connection string of the per-run database. Test workers point `DATABASE_URL` at it. */
		databaseUrl: string;
		/** The PostgreSQL server's log, when the suite started the server itself. */
		serverLogFile: string | null;
	}
}

/** Set to `1` to keep the database (and the server) after the run, to poke at a failure. */
const KEEP_VARIABLE = "TIMEHEX_KEEP_TEST_DB";

/** Runs one statement on the maintenance database and closes the connection again. */
async function onAdminConnection(adminUrl: string, statement: string): Promise<void> {
	const client = new pg.Client(adminUrl);
	await client.connect();

	try {
		await client.query(statement);
	} finally {
		await client.end();
	}
}

/**
 * The version of the server the suite ended up on, warning when it is not the
 * one production runs.
 *
 * Worth saying out loud rather than checking silently: a green run on the wrong
 * major is a weaker claim than it looks, since range, locale and planner
 * behaviour are exactly what this suite is asking about. It is a warning rather
 * than a failure so that a developer whose machine only has the wrong version
 * can still run the suite — CI is on the right one either way.
 */
async function reportServerVersion(adminUrl: string): Promise<string> {
	const client = new pg.Client(adminUrl);
	await client.connect();

	let version: string;
	try {
		const { rows } = await client.query<{ server_version: string }>("SHOW server_version");
		version = rows[0]?.server_version ?? "unknown";
	} finally {
		await client.end();
	}

	const major = Number(/^(\d+)/.exec(version)?.[1]);

	if (major !== PRODUCTION_POSTGRES_MAJOR) {
		console.warn(
			`[integration] Running against PostgreSQL ${version}, but production runs ${PRODUCTION_POSTGRES_MAJOR}. ` +
				`CI uses ${PRODUCTION_POSTGRES_MAJOR}, so this run is the weaker signal. Set ${SERVER_BIN_VARIABLE} to a ` +
				`PostgreSQL ${PRODUCTION_POSTGRES_MAJOR} installation's bin directory to match it.`,
		);
	}

	return version;
}

/** The same server, a different database. */
function databaseUrlFor(adminUrl: string, databaseName: string): string {
	const url = new URL(adminUrl);
	url.pathname = `/${databaseName}`;
	return url.toString();
}

/**
 * Applies every migration to the empty database, exactly as
 * `server/plugins/00.migrate.ts` does on boot.
 *
 * The pool is closed either way. A failure here is the case that matters — it
 * is what a broken migration looks like, which is half of why this suite
 * exists — and an open pool would hold connections on a database the caller is
 * about to drop.
 */
async function migrateFromEmpty(databaseUrl: string): Promise<void> {
	// Set before importing anything that reaches `shared/db`, whose `db` export
	// reads DATABASE_URL once at module load. dotenv does not overwrite a
	// variable that is already set, so this also keeps the developer's `.env`
	// from redirecting the run at their own database.
	process.env.DATABASE_URL = databaseUrl;

	const { runMigrations } = await import("~~/shared/db/migrate");
	const { db } = await import("~~/shared/db");

	try {
		await runMigrations();
	} finally {
		// `$client` is typed as any of the node-postgres client shapes;
		// `drizzle(url)` always builds a Pool, which is the one that can be closed.
		await (db.$client as pg.Pool).end();
	}
}

/**
 * Drops the run's database, reporting rather than throwing if it cannot.
 *
 * Redundant for a throwaway cluster, whose whole data directory is about to
 * go, and the entire cleanup for a borrowed one. Doing it either way keeps the
 * two paths honest.
 */
async function dropDatabase(adminUrl: string, databaseName: string): Promise<void> {
	await onAdminConnection(adminUrl, `DROP DATABASE IF EXISTS "${databaseName}" WITH (FORCE)`).catch(
		(error: unknown) => {
			console.warn(`[integration] Could not drop ${databaseName}:`, error);
		},
	);
}

export default async function setup(project: TestProject) {
	const server = await startPostgresServer();

	// Unique per run rather than per branch: two runs of this suite on one
	// machine must not meet, and unlike the scratch databases in CLAUDE.md
	// nobody is meant to go looking for this one afterwards.
	const databaseName = `timehex_integration_${process.pid}_${randomBytes(4).toString("hex")}`;
	const databaseUrl = databaseUrlFor(server.adminUrl, databaseName);

	let version: string;

	try {
		version = await reportServerVersion(server.adminUrl);
		await onAdminConnection(server.adminUrl, `CREATE DATABASE "${databaseName}"`);
	} catch (error) {
		await server.stop();
		throw error;
	}

	try {
		await migrateFromEmpty(databaseUrl);
	} catch (error) {
		// The database exists by now even though nothing ever got to use it.
		// Stopping the server is enough to be rid of it when the server is ours;
		// on a borrowed one it would sit there forever.
		await dropDatabase(server.adminUrl, databaseName);
		await server.stop();
		throw error;
	}

	project.provide("databaseUrl", databaseUrl);
	project.provide("serverLogFile", server.logFile);

	console.info(`[integration] ${databaseName} on ${server.description}, PostgreSQL ${version}`);

	return async () => {
		if (process.env[KEEP_VARIABLE] === "1") {
			console.info(
				[
					`[integration] ${KEEP_VARIABLE}=1, so the database is still there:`,
					`  psql ${databaseUrl}`,
					// A borrowed server is somebody else's to stop; one of ours is
					// left running, holding a data directory, until it is stopped.
					...(server.logFile == null
						? [`  Drop it with: dropdb --maintenance-db=${server.adminUrl} ${databaseName}`]
						: [`  server log: ${server.logFile}`, `  Nothing will stop this server for you.`]),
				].join("\n"),
			);
			return;
		}

		await dropDatabase(server.adminUrl, databaseName);
		await server.stop();
	};
}
