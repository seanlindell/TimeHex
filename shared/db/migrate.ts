import { migrate } from "drizzle-orm/node-postgres/migrator";
import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";

/**
 * Advisory lock id for the migration run. Arbitrary, but it has to be the same
 * in every instance for the lock to mean anything.
 */
const MIGRATION_LOCK_ID = 827364501;

/**
 * Set once `runMigrations` has finished in this process. Nitro starts the
 * server without waiting for its async plugins, so `/api/health` reads this to
 * stay unhealthy while the boot-time migrations are still running.
 */
let migrationsApplied = false;

/** Whether `runMigrations` has completed successfully in this process. */
export function haveMigrationsBeenApplied(): boolean {
	return migrationsApplied;
}

/**
 * A connection that repeats what the server says while migrating.
 *
 * A migration that has to clean data up before it can add a constraint says
 * what it removed with `RAISE WARNING` — migration 0014 names every duplicate
 * flow it drops, so a timer lost to the old race can be reconstructed by hand.
 * node-postgres delivers those as `notice` events on the connection that raised
 * them and discards them when nothing is listening, which is what happens if
 * the migration runs on the shared pool. So migrations get their own connection
 * with a listener on it, and the warnings reach the deploy log.
 */
export function createMigrationConnection(): pg.Client {
	const client = new pg.Client(process.env.DATABASE_URL!);

	client.on("notice", (notice) => {
		console.warn(`[migrate] ${notice.message ?? "notice with no message"}`);
	});

	return client;
}

/**
 * Applies pending migrations, one instance at a time.
 *
 * Drizzle reads which migrations are already recorded *before* it opens its
 * transaction, so two instances starting together both decide to run the same
 * set: the second then replays DDL the first has already committed and fails on
 * whichever statement isn't idempotent. Holding a session-level advisory lock
 * across the whole run means the second instance reads that table only after
 * the first has committed, and finds nothing left to do.
 *
 * The lock is taken on its own connection because it has to outlive the
 * connection the migration itself runs on.
 */
export async function runMigrations(): Promise<void> {
	const lockConnection = new pg.Client(process.env.DATABASE_URL!);
	await lockConnection.connect();

	const migrationConnection = createMigrationConnection();
	await migrationConnection.connect();

	try {
		await lockConnection.query("SELECT pg_advisory_lock($1)", [MIGRATION_LOCK_ID]);
		await migrate(drizzle(migrationConnection), { migrationsFolder: "./drizzle" });
		migrationsApplied = true;
	} finally {
		await migrationConnection.end();
		// Closing the session releases the lock, including if migrating threw.
		await lockConnection.end();
	}
}
