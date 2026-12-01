import type { CurrentFlowView } from "~~/shared/types/view/CurrentFlowView";

/** Body shared by the flow new/replace endpoints. */
export type FlowInput = {
  timeBucketId?: number | null;
  description?: string | null;
  startTime?: number | null;
  code?: string | null;
  newTags?: number[] | null;
};

/**
 * For a caller that chose its action from the timer it last read: the
 * `StartTime` of the timer it expects to be running, or null when it expects
 * none. When given and the account's timer does not match, nothing is written
 * and the call returns false. Omitted, no check is made.
 */
export type ExpectedFlow = {
  expectedStartTime?: number | null;
};

/** An adjustment can pin the segment ID returned by GET /flow/current. */
export type ReplaceFlowInput = FlowInput & {
  expectedFlowId?: number;
};

/**
 * Body for the flow stop endpoint. `endTime` (whole epoch seconds) banks the
 * timer up to that instant instead of now, for a timer left running: it must
 * fall after the timer's start and no later than now.
 */
export type StopFlowInput = ExpectedFlow & {
  endTime?: number | null;
};

/** Body for the flow split endpoint. */
/** Omit newTags to keep tags; supply a set (including []) to replace continuing tags. */
export type SplitFlowInput = ExpectedFlow & {
  newTags?: number[] | null;
  timeBucketId?: number | null;
  splitTimestamp?: number | null;
  splitTimeAgo?: number | null;
  description?: string | null;
  code?: string | null;
};

/** Identifies a tag by its id or its code for the flow add-tag endpoint. */
export type FlowTagInput = {
  tagId?: number | null;
  code?: string | null;
};

export interface IFlowService {
  getCurrentFlow(userId: number): Promise<CurrentFlowView>;

  newFlow(userId: number, input: FlowInput & ExpectedFlow): Promise<boolean>;

  replaceFlow(userId: number, input: ReplaceFlowInput): Promise<boolean>;

  splitFlow(userId: number, input: SplitFlowInput): Promise<boolean>;

  stopFlow(userId: number, input?: StopFlowInput): Promise<boolean>;

  addTagToCurrentFlow(userId: number, input: FlowTagInput): Promise<boolean>;

  clearCurrentFlowTags(userId: number): Promise<boolean>;
}
