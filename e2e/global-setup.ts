import { resolve } from "node:path";
import { startPostgresServer } from "../test-integration/setup/cluster";
import {
	KEEP_VARIABLE,
	databaseUrlFor,
	dropDatabase,
	onAdminConnection,
	reportServerVersion,
	uniqueDatabaseName,
} from "../test-integration/setup/database";
import { startAppServer, startDevServer, type AppServer } from "./support/environment";

/**
 * Brings up everything the browser suite runs against, and takes it down again.
 *
 * In order: a PostgreSQL server (a throwaway cluster, or the one named by
 * `TIMEHEX_TEST_POSTGRES_URL`), an empty database of this run's own, and the
 * production build of the app pointed at that database on a free port (or
 * `nuxt dev`, for the dev-server check in playwright.dev.config.ts). The app
 * applies the migration chain itself at boot, the way it does everywhere else,
 * so a fresh-database boot is one of the things every run proves.
 *
 * This is global setup rather than Playwright's `webServer` because Playwright
 * starts `webServer` *before* global setup runs, so a `webServer` could never
 * be handed a database that global setup created. Owning both here also fixes
 * the teardown order: the app stops before its database is dropped.
 *
 * Tests learn where the app is from `E2E_BASE_URL`, which the fixtures in
 * `support/fixtures.ts` turn into Playwright's `baseURL`.
 */

const LABEL = "e2e";

/** Which app the run is against: the production build, or `nuxt dev` (playwright.dev.config.ts). */
interface AppKind {
	databasePrefix: string;
	logFile: string;
	start: (options: { databaseUrl: string; logFile: string }) => Promise<AppServer>;
}

const BUILT: AppKind = { databasePrefix: "timehex_e2e", logFile: "test-results/app-server.log", start: startAppServer };

/** The dev-server check's app; its global setup is `dev-global-setup.ts`. */
export const DEV: AppKind = { databasePrefix: "timehex_e2e_dev", logFile: "test-results/dev-server.log", start: startDevServer };

export default function globalSetup() {
	return setUp(BUILT);
}

export async function setUp(kind: AppKind) {
	const server = await startPostgresServer();

	const databaseName = uniqueDatabaseName(kind.databasePrefix);
	const databaseUrl = databaseUrlFor(server.adminUrl, databaseName);

	let version: string;

	try {
		version = await reportServerVersion(server.adminUrl, LABEL);
		await onAdminConnection(server.adminUrl, `CREATE DATABASE "${databaseName}"`);
	} catch (error) {
		await server.stop();
		throw error;
	}

	let app: AppServer;

	try {
		app = await kind.start({ databaseUrl, logFile: resolve(kind.logFile) });
	} catch (error) {
		await dropDatabase(server.adminUrl, databaseName, LABEL);
		await server.stop();
		throw error;
	}

	process.env.E2E_BASE_URL = app.baseUrl;
	process.env.E2E_SERVER_LOG = app.logFile;

	console.info(
		`[${LABEL}] ${app.baseUrl} on ${databaseName} (${server.description}, PostgreSQL ${version}); server log: ${app.logFile}`,
	);

	return async () => {
		// The app goes first whatever happens next: a kept database is for
		// looking at, not for serving, and a dropped one must have no clients.
		await app.stop();

		if (process.env[KEEP_VARIABLE] === "1") {
			console.info(
				[
					`[${LABEL}] ${KEEP_VARIABLE}=1, so the database is still there:`,
					`  psql ${databaseUrl}`,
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
