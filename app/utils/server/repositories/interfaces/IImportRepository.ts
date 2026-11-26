import type { ImportRow } from "~~/shared/types/repository/ImportRow";
import type { Entry } from "~~/shared/types/repository/Entry";
import type { CatalogIdentity } from "~~/shared/utils/catalogValidation";

export interface IImportRepository {
    lockUser(userId: number): Promise<void>;
    existing(userId: number, fingerprints: string[]): Promise<string[]>;
    addReceipts(rows: ImportRow[]): Promise<void>;
    createCatalog(userId: number, kind: "bucket" | "tag", identity: CatalogIdentity): Promise<number>;
    insertEntries(rows: Omit<Entry, "id">[]): Promise<number[]>;
    insertTags(rows: { entry_id: number; tag_id: number }[]): Promise<void>;
    cachedDates(userId: number): Promise<string[]>;
}
