import type { CurrentFlowView } from "~~/shared/types/view/CurrentFlowView";

/** Body shared by the flow new/replace endpoints. */
export type FlowInput = {
  timeBucketId?: number | null;
  description?: string | null;
  startTime?: number | null;
  code?: string | null;
  newTags?: number[] | null;
};

/** Body for the flow split endpoint. */
export type SplitFlowInput = {
  timeBucketId?: number | null;
  splitTimestamp?: number | null;
  splitTimeAgo?: number | null;
  description?: string | null;
  code?: string | null;
};

export interface IFlowService {
  getCurrentFlow(userId: number): Promise<CurrentFlowView>;

  newFlow(userId: number, input: FlowInput): Promise<boolean>;

  replaceFlow(userId: number, input: FlowInput): Promise<boolean>;

  splitFlow(userId: number, input: SplitFlowInput): Promise<boolean>;

  stopFlow(userId: number): Promise<boolean>;
}
