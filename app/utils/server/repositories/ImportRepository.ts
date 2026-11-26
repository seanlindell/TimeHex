import { and, eq, inArray } from "drizzle-orm";
import { getDb } from "~~/shared/db";
import { importRows, timeBuckets, tags, timeEntries, entryTags } from "~~/shared/db/schema";
import type { ImportRow } from "~~/shared/types/repository/ImportRow";
import type { Entry } from "~~/shared/types/repository/Entry";
import type { CatalogIdentity } from "~~/shared/utils/catalogValidation";
import type { IImportRepository } from "./interfaces/IImportRepository";

export class ImportRepository implements IImportRepository {
    async existing(userId: number, fingerprints: string[]): Promise<string[]> {
        if (!fingerprints.length) return [];
        const rows = await getDb().select({ fingerprint: importRows.fingerprint }).from(importRows)
            .where(and(eq(importRows.user_id, userId), inArray(importRows.fingerprint, fingerprints)));
        return rows.map((r) => r.fingerprint);
    }
    async addReceipts(rows: ImportRow[]): Promise<void> {
        if (rows.length) await getDb().insert(importRows).values(rows);
    }
    async createCatalog(userId: number, kind: "bucket" | "tag", identity: CatalogIdentity): Promise<number> {
        const table = kind === "bucket" ? timeBuckets : tags;
        const result = await getDb().insert(table).values({ ...identity, user_id: userId }).returning({ id: table.id });
        return result[0]!.id;
    }
    async insertEntries(rows: Omit<Entry, "id">[]): Promise<number[]> {
        if (!rows.length) return [];
        const result = await getDb().insert(timeEntries).values(rows).returning({ id: timeEntries.id });
        return result.map((row) => row.id);
    }
    async insertTags(rows: { entry_id: number; tag_id: number }[]): Promise<void> {
        if (rows.length) await getDb().insert(entryTags).values(rows);
    }
}
