import { sql, type SQL } from "drizzle-orm";
import pg from "pg";
import { getDb } from "~~/shared/db";

/**
 * Direct access to the test database, for the assertions the repository layer
 * has no method for ("is the row actually gone?", "what does the column
 * really hold?"). Tests read through these rather than through the code they
 * are checking, so a repository bug cannot hide itself.
 */

/** Runs a statement and hands back its rows. */
export async function query<TRow extends Record<string, unknown>>(statement: SQL): Promise<TRow[]> {
	const result = await getDb().execute(statement);
	return result.rows as TRow[];
}

/** The number of rows a `SELECT COUNT(*)`-shaped statement matches. */
export async function countRows(statement: SQL): Promise<number> {
	const rows = await query<{ count: string }>(statement);
	return Number(rows[0]?.count ?? 0);
}

/** Names of the tables in the connected database's `public` schema. */
export async function listTables(): Promise<string[]> {
	const rows = await query<{ table_name: string }>(
		sql`SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE' ORDER BY table_name`,
	);

	return rows.map((row) => row.table_name);
}

/** Names of the indexes on a table. */
export async function listIndexes(tableName: string): Promise<string[]> {
	const rows = await query<{ indexname: string }>(
		sql`SELECT indexname FROM pg_indexes WHERE schemaname = 'public' AND tablename = ${tableName} ORDER BY indexname`,
	);

	return rows.map((row) => row.indexname);
}

/** The labels of a PostgreSQL enum type, in declaration order. */
export async function enumLabels(typeName: string): Promise<string[]> {
	const rows = await query<{ enumlabel: string }>(
		sql`SELECT enumlabel FROM pg_enum JOIN pg_type ON pg_type.oid = pg_enum.enumtypid WHERE typname = ${typeName} ORDER BY enumsortorder`,
	);

	return rows.map((row) => row.enumlabel);
}

/**
 * Opens `count` pooled connections and hands them back idle.
 *
 * Two service calls started together only really overlap if the pool already
 * has a connection for each of them. Otherwise the second one waits on a TCP
 * connect and a handshake, which on a local server takes longer than the first
 * call's entire sequence of queries — so the two never interleave and a test
 * meant to exercise a race quietly stops exercising one.
 */
export async function warmConnectionPool(count = 2): Promise<void> {
	await Promise.all(Array.from({ length: count }, async () => await query(sql`SELECT 1`)));
}

/**
 * A connection outside the pool the repositories use, for a test that needs to
 * hold a transaction open *while* the code under test runs against a different
 * one. Close it with `client.end()`; leaving it open holds its locks for the
 * rest of the run.
 */
export async function openSeparateConnection(): Promise<pg.Client> {
	const client = new pg.Client(process.env.DATABASE_URL!);
	await client.connect();

	return client;
}

/**
 * Waits until some other connection is blocked on a lock inside a statement
 * mentioning `tableName`.
 *
 * This is how a test arranges an interleaving instead of hoping for one: rather
 * than sleeping and trusting that the code under test got far enough, wait
 * until the server itself says it is waiting. Throws rather than hanging if it
 * never blocks, because "the thing I meant to serialize never happened" should
 * fail loudly instead of passing quietly.
 */
export async function waitForBlockedStatement(tableName: string, timeoutMs = 10_000): Promise<void> {
	// This timeout must still advance in tests that freeze the application clock.
	const deadline = performance.now() + timeoutMs;

	while (performance.now() < deadline) {
		const blocked = await countRows(
			sql`SELECT COUNT(*) AS count FROM pg_stat_activity
				WHERE datname = current_database()
					AND wait_event_type = 'Lock'
					AND query ILIKE ${"%" + tableName + "%"}`,
		);

		if (blocked > 0) return;

		await new Promise((resolve) => setTimeout(resolve, 10));
	}

	throw new Error(`No statement was blocked on a lock in "${tableName}" within ${timeoutMs}ms.`);
}

/** A PostgreSQL error, as far as a test cares about one. */
export interface DatabaseError {
	/** The SQLSTATE, e.g. `23505` for a unique violation. */
	code: string;
	/** The constraint that rejected the statement, when one did. */
	constraint: string | null;
	message: string;
}

/**
 * The PostgreSQL error inside whatever the driver or the ORM wrapped it in.
 * Drizzle re-throws query failures with the driver error as the `cause`, so the
 * SQLSTATE can be a couple of levels down.
 */
function findDatabaseError(error: unknown): DatabaseError | null {
	let current = error;

	while (current != null && typeof current === "object") {
		if ("code" in current && typeof current.code === "string" && /^[0-9A-Z]{5}$/.test(current.code)) {
			return {
				code: current.code,
				constraint: "constraint" in current && typeof current.constraint === "string" ? current.constraint : null,
				message: "message" in current && typeof current.message === "string" ? current.message : String(current),
			};
		}

		current = "cause" in current ? current.cause : null;
	}

	return null;
}

/**
 * Asserts that `work` is rejected by PostgreSQL, and returns the SQLSTATE and
 * constraint so the caller can say *which* rule stopped it. Failing the
 * statement for some unrelated reason is not the same thing as the constraint
 * holding, so anything that is not a database error is re-thrown.
 */
export async function expectDatabaseError(work: () => Promise<unknown>): Promise<DatabaseError> {
	try {
		await work();
	} catch (error) {
		const databaseError = findDatabaseError(error);
		if (databaseError != null) return databaseError;

		throw error;
	}

	throw new Error("Expected the database to reject this statement, but it succeeded.");
}
