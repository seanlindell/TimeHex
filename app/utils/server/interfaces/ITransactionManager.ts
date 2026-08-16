export type TransactionOptions = {
	isolationLevel?: "read uncommitted" | "read committed" | "repeatable read" | "serializable";
	accessMode?: "read only" | "read write";
	deferrable?: boolean;
};

export interface ITransactionManager {
	/**
	 * Runs `work` in one transaction. Repository operations inside the callback
	 * share its connection and snapshot; writes commit or roll back together.
	 * Options apply when this call opens the outermost transaction.
	 */
	run<T>(work: () => Promise<T>, options?: TransactionOptions): Promise<T>;
}
