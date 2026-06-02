import type { Flow } from "~~/shared/types/repository/Flow";
import type { Bucket } from "~~/shared/types/repository/Bucket";

/** The current flow joined with its (nullable) time bucket. */
export type FlowWithBucket = {
    flow: Flow;
    bucket: Bucket | null;
};

export interface IFlowRepository {

    getCurrentFlow(userId: number): Promise<Flow | null>;

    getCurrentFlowWithBucket(userId: number): Promise<FlowWithBucket | null>;

    createFlow(flow: Omit<Flow, "id">): Promise<number>;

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
