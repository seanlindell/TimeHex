import type pg from "pg";
import type { TestProject } from "vitest/node";
import { startPostgresServer } from "./cluster";
import {
	KEEP_VARIABLE,
	databaseUrlFor,
	dropDatabase,
	onAdminConnection,
	reportServerVersion,
	uniqueDatabaseName,
} from "./database";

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

const LABEL = "integration";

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

	const { runMigrations } = await import("~~/shared/db/migrator");
	const { db } = await import("~~/shared/db");

	try {
		await runMigrations();
	} finally {
		// `$client` is typed as any of the node-postgres client shapes;
		// `drizzle(url)` always builds a Pool, which is the one that can be closed.
		await (db.$client as pg.Pool).end();
	}
}

export default async function setup(project: TestProject) {
	const server = await startPostgresServer();

	const databaseName = uniqueDatabaseName("timehex_integration");
	const databaseUrl = databaseUrlFor(server.adminUrl, databaseName);

	let version: string;

	try {
		version = await reportServerVersion(server.adminUrl, LABEL);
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
		await dropDatabase(server.adminUrl, databaseName, LABEL);
		await server.stop();
		throw error;
	}

	project.provide("databaseUrl", databaseUrl);
	project.provide("serverLogFile", server.logFile);

	console.info(`[${LABEL}] ${databaseName} on ${server.description}, PostgreSQL ${version}`);

	return async () => {
		if (process.env[KEEP_VARIABLE] === "1") {
			console.info(
				[
					`[${LABEL}] ${KEEP_VARIABLE}=1, so the database is still there:`,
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

		await dropDatabase(server.adminUrl, databaseName, LABEL);
		await server.stop();
	};
}
