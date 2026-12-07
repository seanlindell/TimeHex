import type { Flow } from "~~/shared/types/repository/Flow";
import type { Bucket } from "~~/shared/types/repository/Bucket";

/** The current flow joined with its (nullable) time bucket. */
export type FlowWithBucket = {
    flow: Flow;
    bucket: Bucket | null;
};

/**
 * A second flow tried to start for an account that already has one — the
 * `time_flows.user_id` unique constraint refusing the losing half of a race.
 * Callers translate it into "could not start flow" rather than a 500.
 */
export class FlowAlreadyRunningError extends Error {
    constructor(options?: ErrorOptions) {
        super("A flow is already running for this account", options);
        this.name = "FlowAlreadyRunningError";
    }
}

export interface IFlowRepository {

    getCurrentFlow(userId: number): Promise<Flow | null>;

    /**
     * The current flow, locked (`SELECT ... FOR UPDATE`) until the surrounding
     * transaction ends. **Only meaningful inside `transactionManager.run`**:
     * this is what stops two transitions from both acting on the same flow, so
     * every transition that reads the flow and then writes based on it reads it
     * through this. A concurrent transaction that deletes the flow first leaves
     * this returning null, which is the truthful answer for the loser.
     *
     * It cannot lock a row that does not exist yet, so the "no flow running"
     * case is guarded by the unique constraint on `user_id` instead — see
     * `FlowAlreadyRunningError`.
     */
    getCurrentFlowForUpdate(userId: number): Promise<Flow | null>;

    getCurrentFlowWithBucket(userId: number): Promise<FlowWithBucket | null>;

    /** @throws {FlowAlreadyRunningError} when the account already has a flow. */
    createFlow(flow: Omit<Flow, "id">): Promise<number>;

    /** Assigns a new ID to the next segment. The old segment's tag links must already be removed. */
    restartFlow(
        flowId: number,
        fields: Pick<Flow, "description" | "start_time" | "time_bucket_id">,
    ): Promise<number>;

    updateCurrentFlow(
        userId: number,
        fields: { description: string | null; start_time?: number; time_bucket_id: number },
        expectedFlowId?: number,
    ): Promise<number | null>;

    deleteCurrentFlow(userId: number): Promise<boolean>;
}
