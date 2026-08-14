import { migrate } from "drizzle-orm/node-postgres/migrator";
import pg from "pg";
import { db } from "./index";

/**
 * Advisory lock id for the migration run. Arbitrary, but it has to be the same
 * in every instance for the lock to mean anything.
 */
const MIGRATION_LOCK_ID = 827364501;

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
 * individual pooled connections the migration itself uses.
 */
export async function runMigrations(): Promise<void> {
	const lockConnection = new pg.Client(process.env.DATABASE_URL!);
	await lockConnection.connect();

	try {
		await lockConnection.query("SELECT pg_advisory_lock($1)", [MIGRATION_LOCK_ID]);
		await migrate(db, { migrationsFolder: "./drizzle" });
	} finally {
		// Closing the session releases the lock, including if migrating threw.
		await lockConnection.end();
	}
}
