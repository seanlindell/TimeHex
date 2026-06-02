import type { Entry } from "~~/shared/types/service/Entry";
import type { EditEntryView } from "~~/shared/types/view/EditEntryView";
import type { EntryView } from "~~/shared/types/view/EntryView";
import type { QueryResultView } from "~~/shared/types/view/QueryResultView";

/** Query parameters for the entry summary endpoint (any may be absent at runtime). */
export type SummaryEntriesInput = {
  startTime: number;
  endTime: number;
  minimumDuration: number;
  date: string;
};

/** Filters for the custom entry search endpoint. */
export type EntrySearchInput = {
  startTime: number;
  endTime: number;
  minDuration: number;
  maxDuration: number;
  bucketIds: number[];
  description: string | null;
  tagIds: number[];
};

export interface IEntryService {
  getEntryById(entryId: number, userId: number): Promise<Entry | null>;

  deleteEntryById(entryId: number, userId: number): Promise<boolean>;

  getEntryViewModelById(entryId: number, userId: number): Promise<EditEntryView | null>;

  getTodayEntries(userId: number): Promise<EntryView[]>;

  getSummaryEntries(userId: number, input: SummaryEntriesInput): Promise<EntryView[]>;

  searchEntries(userId: number, filters: EntrySearchInput): Promise<QueryResultView>;
}
