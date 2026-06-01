import type { Entry } from "~~/shared/types/service/Entry";
import type { EditEntryView } from "~~/shared/types/view/EditEntryView";

export interface IEntryService {
  getEntryById(entryId: number, userId: number): Promise<Entry | null>;

  deleteEntryById(entryId: number, userId: number): Promise<boolean>;

  getEntryViewModelById(entryId: number, userId: number): Promise<EditEntryView | null>;
}