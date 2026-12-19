export interface ITransactionManager {
	/**
	 * Runs `work` atomically: every repository write performed inside the
	 * callback commits together, or rolls back together if `work` throws.
	 * Pass cacheUserId when the transaction takes the account cache lock,
	 * so contenders queue before borrowing a pooled connection.
	 * Use this to wrap service methods that perform multiple dependent writes.
	 */
	run<T>(work: () => Promise<T>, cacheUserId?: number): Promise<T>;

	/**
	 * Runs `work` inside a read-only REPEATABLE READ transaction, so the
	 * repository reads it makes all see one consistent snapshot. Use this for
	 * a read spanning several tables that must agree with each other, such as
	 * the data export. Any write inside it fails.
	 */
	runReadOnlySnapshot<T>(work: () => Promise<T>): Promise<T>;
}
