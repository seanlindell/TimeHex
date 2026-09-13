import { randomBytes } from "node:crypto";
import pg from "pg";
import { PRODUCTION_POSTGRES_MAJOR, SERVER_BIN_VARIABLE } from "./cluster";

/**
 * The per-run database: creating one nothing else will pick, and dropping it
 * again. Shared by the integration suite and the browser suite, so it must stay
 * free of anything vitest- or Playwright-specific.
 */

/** Set to `1` to keep the database (and the server) after the run, to poke at a failure. */
export const KEEP_VARIABLE = "TIMEHEX_KEEP_TEST_DB";

/** Runs one statement on the maintenance database and closes the connection again. */
export async function onAdminConnection(adminUrl: string, statement: string): Promise<void> {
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
export async function reportServerVersion(adminUrl: string, label: string): Promise<string> {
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
			`[${label}] Running against PostgreSQL ${version}, but production runs ${PRODUCTION_POSTGRES_MAJOR}. ` +
				`CI uses ${PRODUCTION_POSTGRES_MAJOR}, so this run is the weaker signal. Set ${SERVER_BIN_VARIABLE} to a ` +
				`PostgreSQL ${PRODUCTION_POSTGRES_MAJOR} installation's bin directory to match it.`,
		);
	}

	return version;
}

/** The same server, a different database. */
export function databaseUrlFor(adminUrl: string, databaseName: string): string {
	const url = new URL(adminUrl);
	url.pathname = `/${databaseName}`;
	return url.toString();
}

/**
 * A name unique per run rather than per branch: two runs of a suite on one
 * machine must not meet, and unlike the scratch databases in CLAUDE.md nobody is
 * meant to go looking for this one afterwards. The prefix says which suite left
 * it behind, should one ever be left behind.
 */
export function uniqueDatabaseName(prefix: string): string {
	return `${prefix}_${process.pid}_${randomBytes(4).toString("hex")}`;
}

/**
 * Drops the run's database, reporting rather than throwing if it cannot.
 *
 * Redundant for a throwaway cluster, whose whole data directory is about to
 * go, and the entire cleanup for a borrowed one. Doing it either way keeps the
 * two paths honest.
 */
export async function dropDatabase(adminUrl: string, databaseName: string, label: string): Promise<void> {
	await onAdminConnection(adminUrl, `DROP DATABASE IF EXISTS "${databaseName}" WITH (FORCE)`).catch(
		(error: unknown) => {
			console.warn(`[${label}] Could not drop ${databaseName}:`, error);
		},
	);
}
