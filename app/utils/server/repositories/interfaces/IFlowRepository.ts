import type { Flow } from "~~/shared/types/repository/Flow";
import type { Bucket } from "~~/shared/types/repository/Bucket";

/** The current flow joined with its (nullable) time bucket. */
export type FlowWithBucket = {
    flow: Flow;
    bucket: Bucket | null;
};

export interface IFlowRepository {

    /**
     * Blocks until no other transaction is mid-transition for this user, then
     * holds that exclusion until the current transaction commits or rolls back.
     *
     * **Only meaningful inside `transactionManager.run`** — the lock is
     * transaction-scoped, so calling it on the pool takes and releases the lock
     * within the implicit single-statement transaction and protects nothing.
     * Take it before reading the current flow: reading first and locking after
     * leaves exactly the read-then-write window it exists to close.
     */
    lockUserFlows(userId: number): Promise<void>;

    getCurrentFlow(userId: number): Promise<Flow | null>;

    getCurrentFlowWithBucket(userId: number): Promise<FlowWithBucket | null>;

    /**
     * Inserts a flow, or returns null when the user already has one — the
     * `time_flows_user_id_unique` index makes that a conflict rather than a
     * second running flow, so callers get a result to act on instead of an
     * exception.
     */
    createFlow(flow: Omit<Flow, "id">): Promise<number | null>;

    updateFlow(
        flowId: number,
        fields: Partial<Pick<Flow, "description" | "start_time" | "time_bucket_id">>,
    ): Promise<boolean>;

    updateCurrentFlow(
        userId: number,
        fields: { description: string | null; start_time?: number; time_bucket_id: number },
    ): Promise<number | null>;

    deleteCurrentFlow(userId: number): Promise<boolean>;
}
