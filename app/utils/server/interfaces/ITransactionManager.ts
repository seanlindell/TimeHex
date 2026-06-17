export interface ITransactionManager {
	/**
	 * Runs `work` atomically: every repository write performed inside the
	 * callback commits together, or rolls back together if `work` throws.
	 * Use this to wrap service methods that perform multiple dependent writes.
	 */
	run<T>(work: () => Promise<T>): Promise<T>;
}
