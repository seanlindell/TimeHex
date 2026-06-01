import type { Entry } from "~~/shared/types/repository/Entry";

export interface IEntryRepository {
    getEntryById(entryId: number, userId: number): Promise<Entry | null>;

    deleteEntryById(entryId: number, userId: number): Promise<boolean>;
}