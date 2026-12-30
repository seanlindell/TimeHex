import type { TimezoneTimeline } from "../timezoneTimeline";
import type { Entry } from "~~/shared/types/service/Entry";
import type { EditEntryView } from "~~/shared/types/view/EditEntryView";
import type { EntryView } from "~~/shared/types/view/EntryView";
import type { QueryResultView } from "~~/shared/types/view/QueryResultView";
import type { HourlyHeatmapView } from "~~/shared/types/view/HourlyHeatmapView";
import type { EntryMatchRule } from "~~/shared/types/entryMatchRule";

/** Query parameters for the entry summary endpoint (any may be absent at runtime). */
export type SummaryEntriesInput = {
  startTime?: number;
  endTime?: number;
  minimumDuration?: number;
  date?: string;
  /**
   * Every entry that overlaps the range, including one that started before it
   * or runs on past it, instead of every entry that ends in it (what the day
   * views list). The entry form's default for a new entry on a day reads this,
   * so an entry running past midnight counts as taken time.
   */
  overlapping?: boolean;
};

/** Filters for the custom entry search endpoint. */
export type EntrySearchInput = {
  startTime: number;
  endTime: number;
  minDuration: number;
  /** Inclusive upper duration limit in seconds, or null for no maximum. */
  maxDuration: number | null;
  bucketIds: number[];
  description: string | null;
  tagIds: number[];
  /** How bucketIds and tagIds combine; an empty list drops its side of the rule. */
  matchRule: EntryMatchRule;
};

/** Body for creating an entry manually. */
export type CreateEntryInput = {
  timeBucketId: number;
  startTime: number;
  endTime: number;
  description?: string | null;
  newTags: number[];
  /** Completed time only. Reuses the ID of an exact match. */
  quickEntry?: boolean;
  /** Reuses the ID of an exact match, as `quickEntry` does, but time that has not passed yet is fine. */
  reuseIdentical?: boolean;
};

/** Body for editing an entry. */
export type EditEntryInput = {
  id: number;
  description?: string | null;
  timeBucketId?: number;
  startTime?: number;
  endTime?: number;
  /** Replaces every tag on the entry; omitted, the entry keeps its tags. */
  newTags?: number[];
  /**
   * What the client read for each field it changes. A field whose stored
   * value no longer matches was changed elsewhere since (another tab or
   * device), and the edit is refused rather than putting the old value back
   * over that change. Each is optional, so a client that sends none keeps
   * last-write-wins.
   */
  expected?: EditEntryExpectation;
};

export type EditEntryExpectation = {
  description?: string | null;
  timeBucketId?: number | null;
  startTime?: number;
  endTime?: number;
  tagIds?: number[];
};

/**
 * How an edit ended. `conflict`: a field the edit changes was changed
 * elsewhere since the client read it (`EditEntryInput.expected`).
 */
export type EditEntryResult =
  | { success: true }
  | { success: false; reason: "invalid" | "conflict" };

/** Body for splitting an entry into two. */
export type SplitEntryInput = {
  id: number;
  firstTimeBucketId?: number;
  secondTimeBucketId?: number;
  firstDescription?: string | null;
  secondDescription?: string | null;
  splitTimestamp: number;
};

export interface IEntryService {
  getEntryById(entryId: number, userId: number): Promise<Entry | null>;

  deleteEntryById(entryId: number, userId: number): Promise<boolean>;

  getEntryViewModelById(entryId: number, userId: number): Promise<EditEntryView | null>;

  getTodayEntries(userId: number): Promise<EntryView[]>;

  getSummaryEntries(userId: number, input: SummaryEntriesInput): Promise<EntryView[]>;

  searchEntries(userId: number, filters: EntrySearchInput): Promise<QueryResultView>;

  createEntry(userId: number, input: CreateEntryInput): Promise<number | null>;

  editEntry(userId: number, input: EditEntryInput): Promise<EditEntryResult>;

  splitEntry(userId: number, input: SplitEntryInput): Promise<boolean>;

  getHourlyBucketHeatmap(
    userId: number,
    startTimestamp: number,
    endTimestamp: number,
    zone: TimezoneTimeline,
  ): Promise<HourlyHeatmapView>;
}
