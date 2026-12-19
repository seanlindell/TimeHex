import { runInReadOnlySnapshot, runInTransaction } from "~~/shared/db";
import type { ITransactionManager } from "./interfaces/ITransactionManager";

/**
 * The unit of work that opens database transactions. It is the one place
 * outside the `getDb()` helper that touches the transaction machinery; services
 * depend on this (via `ITransactionManager`) so they never import `db` directly.
 */
export class TransactionManager implements ITransactionManager {
	async run<T>(work: () => Promise<T>, cacheUserId?: number): Promise<T> {
		return await runInTransaction(work, cacheUserId);
	}

	async runReadOnlySnapshot<T>(work: () => Promise<T>): Promise<T> {
		return await runInReadOnlySnapshot(work);
	}
}
