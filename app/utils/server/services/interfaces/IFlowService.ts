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

/**
 * The outcome of a flow transition (start, replace, split, stop).
 *
 * - `success` — the transition was applied, or there was nothing to apply.
 * - `rejected` — the request itself was not valid: no bucket given, a bucket or
 *   tag the user does not own, a split point outside the running flow, or a
 *   stop with nothing running.
 * - `conflict` — another transition for the same user committed first and this
 *   one changed nothing. Transitions are serialized per user, so this is the
 *   backstop for a writer that bypassed that serialization rather than an
 *   outcome the flow endpoints produce in normal use.
 */
export type FlowTransitionOutcome = "success" | "rejected" | "conflict";

/** Message the flow endpoints return for a `conflict` outcome. */
export const FLOW_CONFLICT_MESSAGE = "Another flow change for this account won the race; nothing was changed";

/** Identifies a tag by its id or its code for the flow add-tag endpoint. */
export type FlowTagInput = {
  tagId?: number | null;
  code?: string | null;
};

export interface IFlowService {
  getCurrentFlow(userId: number): Promise<CurrentFlowView>;

  newFlow(userId: number, input: FlowInput): Promise<FlowTransitionOutcome>;

  replaceFlow(userId: number, input: FlowInput): Promise<FlowTransitionOutcome>;

  splitFlow(userId: number, input: SplitFlowInput): Promise<FlowTransitionOutcome>;

  stopFlow(userId: number): Promise<FlowTransitionOutcome>;

  addTagToCurrentFlow(userId: number, input: FlowTagInput): Promise<boolean>;

  clearCurrentFlowTags(userId: number): Promise<boolean>;
}
