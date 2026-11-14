import "dotenv/config";
import { AsyncLocalStorage } from "node:async_hooks";
import { drizzle } from "drizzle-orm/node-postgres";
import type { PgDatabase } from "drizzle-orm/pg-core";
import type { NodePgQueryResultHKT } from "drizzle-orm/node-postgres";
import * as schema from "./schema";

export const db = drizzle(process.env.DATABASE_URL!, { schema });

/**
 * Either the connection-pool database or an open transaction. Repositories run
 * their queries against whichever one is active (see `getDb`), so the same
 * repository method works inside or outside a transaction.
 */
export type DbExecutor = PgDatabase<NodePgQueryResultHKT, typeof schema>;

// Holds the transaction that is currently open on this async call stack, if any.
const transactionStorage = new AsyncLocalStorage<DbExecutor>();

/**
 * The executor every repository should use. Returns the active transaction when
 * called from inside `runInTransaction`, otherwise the connection pool.
 *
 * Call this at query time (not at module load) so the ambient transaction is
 * picked up correctly.
 */
export function getDb(): DbExecutor {
	return transactionStorage.getStore() ?? db;
}

/**
 * Runs `work` inside a single database transaction. Every repository call made
 * (directly or transitively) inside `work` automatically uses the transaction
 * connection via `getDb()`, so the writes commit together or roll back together
 * if `work` throws. If a transaction is already open on this call stack, the
 * existing one is reused rather than nesting a savepoint.
 */
export async function runInTransaction<T>(work: () => Promise<T>): Promise<T> {
	if (transactionStorage.getStore() != null) {
		return await work();
	}

	return await db.transaction((tx) => transactionStorage.run(tx, work));
}

/**
 * Runs `work` inside one read-only REPEATABLE READ transaction, so every query
 * it makes sees the database as it stood when the first one ran. For a read
 * that spans several tables and must agree with itself — the data export
 * reads entries, their tags and the catalog separately, and a write landing
 * between two of those reads would otherwise leave an entry pointing at a tag
 * the export never saw.
 *
 * Inside an already-open transaction it reuses that one, whose isolation level
 * is already fixed.
 */
export async function runInReadOnlySnapshot<T>(work: () => Promise<T>): Promise<T> {
	if (transactionStorage.getStore() != null) {
		return await work();
	}

	return await db.transaction((tx) => transactionStorage.run(tx, work), {
		isolationLevel: "repeatable read",
		accessMode: "read only",
	});
}
