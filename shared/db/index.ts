import "dotenv/config";
import { AsyncLocalStorage } from "node:async_hooks";
import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import { logServerError } from "../server/errorLog";
import type { PgDatabase } from "drizzle-orm/pg-core";
import type { NodePgQueryResultHKT } from "drizzle-orm/node-postgres";
import * as schema from "./schema";
import { connectionTimeoutMillis, idleInTransactionTimeoutMillis } from "./timeouts";

const pool = new pg.Pool({
	connectionString: process.env.DATABASE_URL!,
	connectionTimeoutMillis: connectionTimeoutMillis(),
	idle_in_transaction_session_timeout: idleInTransactionTimeoutMillis(),
});
// pg discards the idle client before emitting this event. Handling it lets
// the pool open a replacement on demand and keeps client credentials out of logs.
pool.on("error", (error) => logServerError("Idle database connection failed", error));

// pg-pool listens on a client only while it is idle in the pool. A checked-out
// client can also lose its connection, including while PostgreSQL is timing out
// an idle transaction. pg rejects pending queries and discards it on release.
const logCheckedOutError = (error: Error) => logServerError("Checked-out database connection failed", error);
pool.on("acquire", (client) => client.on("error", logCheckedOutError));
pool.on("release", (_error, client) => client.off("error", logCheckedOutError));

export const db = drizzle({ client: pool, schema });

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
export async function runInTransaction<T>(work: () => Promise<T>, cacheUserId?: number): Promise<T> {
	if (transactionStorage.getStore() != null) {
		return await work();
	}

	const run = () => db.transaction((tx) => transactionStorage.run(tx, work));
	if (cacheUserId === undefined) return await run();

	// Nested calls above already own a connection and must never queue
	// behind another transaction waiting on their advisory lock.
	return await withCacheSlot(cacheUserId, run);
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

// Let PostgreSQL serialize one holder and one successor per account. Extra
// callers wait here, leaving the rest of the pool available for other users.
// The advisory lock remains authoritative across server processes.
type CacheQueue = { active: number; waiting: Set<() => void> };
const cacheQueues = new Map<number, CacheQueue>();

async function withCacheSlot<T>(userId: number, run: () => Promise<T>): Promise<T> {
	const queue = cacheQueues.get(userId) ?? { active: 0, waiting: new Set<() => void>() };
	cacheQueues.set(userId, queue);
	if (queue.active < 2) {
		queue.active++;
	} else {
		await new Promise<void>((resolve, reject) => {
			const resume = () => {
				clearTimeout(timer);
				resolve();
			};
			const timer = setTimeout(() => {
				queue.waiting.delete(resume);
				reject(new Error("Timed out waiting for a day cache transaction"));
			}, connectionTimeoutMillis());
			queue.waiting.add(resume);
		});
	}

	try {
		return await run();
	} finally {
		// Transfer the slot directly so a new arrival cannot jump the queue.
		const next = queue.waiting.values().next().value;
		if (next) {
			queue.waiting.delete(next);
			next();
		} else if (--queue.active === 0) {
			cacheQueues.delete(userId);
		}
	}
}
