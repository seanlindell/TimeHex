import { describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { DateTime } from "luxon";
import { getDb, db } from "~~/shared/db";
import { importRows, timeEntries, timeBuckets, entryTags, dayRecords, users } from "~~/shared/db/schema";
import { createUser, createBucket, createDayRecord, createGoal } from "./helpers/factories";
import { resolve } from "./helpers/container";
import type { ImportInput } from "~~/shared/types/view/ImportView";
import { ImportService } from "~~/app/utils/server/services/ImportService";

function input(bucketId: number): ImportInput {
    return {
        Csv: 'Project,Description,Start date,Start time,End date,End time,Tags\nWork,Overnight,2024-01-15,23:30,2024-01-16,01:00,focus',
        Options: { DateFormat: 'yyyy-MM-dd', IncludeClient: false, Overlap: 'reject' },
        Buckets: [{ Source: '["Work"]', ExistingId: bucketId }],
        Tags: [{ Source: 'focus', Create: { name: 'Focus', code: 'FOC', color: '#3366cc' } }],
    };
}
describe('Toggl import transaction', () => {
    it('commits tags/entries/receipts, refreshes stale day caches and safely skips repeated/overlapping exports', async () => {
        const user = await createUser();
        const bucketId = await createBucket(user.id);
        await createGoal(user.id, { bucketIds: [bucketId] });
        await createDayRecord(user.id, { date: '2024-01-16', percentage: '0' });
        const service = resolve('importService'), request = input(bucketId);
        const preview = await service.preview(user.id, request);
        const result = await service.commit(user.id, { ...request, PreviewDigest: preview.Digest });
        expect(result).toEqual({ Imported: 1, Skipped: 0, CacheRefreshed: true });
        const entries = await getDb().select().from(timeEntries).where(eq(timeEntries.user_id, user.id));
        expect(entries).toHaveLength(1);
        expect(entries[0]!.end_time - entries[0]!.start_time).toBe(5400);
        expect(await getDb().select().from(entryTags).where(eq(entryTags.entry_id, entries[0]!.id))).toHaveLength(1);
        expect((await getDb().select().from(dayRecords).where(eq(dayRecords.user_id, user.id)))[0]!.cached_percentage).not.toBe('0');
        // The exact confirmation request is also safe after its new codes exist.
        expect(await service.commit(user.id, { ...request, PreviewDigest: preview.Digest })).toMatchObject({ Imported: 0, Skipped: 1 });
        // Mapping changes do not change source identity.
        const tag = (await resolve('tagRepository').getAllTags(user.id))[0]!;
        const retry = { ...request, Tags: [{ Source: 'focus', ExistingId: tag.id }] };
        const retryPreview = await service.preview(user.id, retry);
        expect(retryPreview.Duplicates).toBe(1);
        expect(await service.commit(user.id, { ...retry, PreviewDigest: retryPreview.Digest })).toMatchObject({ Imported: 0, Skipped: 1 });
        expect(await getDb().select().from(importRows).where(eq(importRows.user_id, user.id))).toHaveLength(1);
    });
    it('rebuilds a stale cache row created by another connection during the commit', async () => {
        const user = await createUser();
        const bucketId = await createBucket(user.id);
        await createGoal(user.id, { bucketIds: [bucketId] });
        const service = resolve('importService'), request = input(bucketId);
        const preview = await service.preview(user.id, request);
        const repository = resolve('dayRecordRepository');
        const remove = repository.deleteDayRecordsByUserId.bind(repository);
        const hook = vi.spyOn(repository, 'deleteDayRecordsByUserId').mockImplementationOnce(async id => {
            const result = await remove(id);
            // Explicit pool access models another request outside the ambient import transaction.
            await db.insert(dayRecords).values({ user_id: user.id, date: '2024-01-16', cached_percentage: '0', last_updated: '2024-01-16' });
            return result;
        });
        try { expect(await service.commit(user.id, { ...request, PreviewDigest: preview.Digest })).toMatchObject({ Imported: 1, CacheRefreshed: true }); }
        finally { hook.mockRestore(); }
        const cached = await getDb().select().from(dayRecords).where(eq(dayRecords.user_id, user.id));
        expect(cached.find(r => r.date === '2024-01-16')!.cached_percentage).not.toBe('0');
    });
    it('imports both repeated-hour occurrences from separate exports and guards each retry', async () => {
        const user = await createUser();
        const bucketId = await createBucket(user.id);
        const service = resolve('importService');
        const request = input(bucketId);
        request.Csv = 'Project,Description,Start date,Start time,End date,End time\nWork,Repeated hour,2024-11-03,01:30,2024-11-03,01:45';
        request.Tags = [];
        for (const Overlap of ['earlier', 'later'] as const) {
            const source = { ...request, Options: { ...request.Options, Overlap } };
            const preview = await service.preview(user.id, source);
            expect(await service.commit(user.id, { ...source, PreviewDigest: preview.Digest })).toMatchObject({ Imported: 1 });
            expect(await service.commit(user.id, { ...source, PreviewDigest: preview.Digest })).toMatchObject({ Imported: 0, Skipped: 1 });
        }
        const rows = await getDb().select().from(timeEntries).where(eq(timeEntries.user_id, user.id));
        expect(rows).toHaveLength(2);
        expect(Math.abs(rows[0]!.start_time - rows[1]!.start_time)).toBe(3600);
    });
    it('rolls back catalog creations, entries and receipts on a late failure', async () => {
        const user = await createUser();
        const request = input(1);
        request.Buckets = [{ Source: '["Work"]', Create: { name: 'Work', code: 'WRK', color: '#3366cc' } }];
        const repository = resolve('importRepository');
        const service = new ImportService({
            importRepository: { lockUser: repository.lockUser.bind(repository), existing: repository.existing.bind(repository), addReceipts: repository.addReceipts.bind(repository), createCatalog: repository.createCatalog.bind(repository), insertEntries: repository.insertEntries.bind(repository), cachedDates: repository.cachedDates.bind(repository), insertTags: vi.fn().mockRejectedValue(new Error('simulated failure')) },
            bucketRepository: resolve('bucketRepository'), tagRepository: resolve('tagRepository'), settingsRepository: resolve('settingsRepository'), transactionManager: resolve('transactionManager'), dayRecordRepository: resolve('dayRecordRepository'), dayRecordService: resolve('dayRecordService'),
        });
        const preview = await service.preview(user.id, request);
        await expect(service.commit(user.id, { ...request, PreviewDigest: preview.Digest })).rejects.toThrow('simulated failure');
        for (const table of [timeEntries, timeBuckets, importRows]) expect(await getDb().select().from(table).where(eq(table.user_id, user.id))).toHaveLength(0);
        expect(await resolve('tagRepository').getAllTags(user.id)).toHaveLength(0);
    });
    it('serializes simultaneous confirmations, including new catalog creation', async () => {
        const user = await createUser();
        const request = input(await createBucket(user.id));
        const service = resolve('importService');
        const preview = await service.preview(user.id, request);
        const results = await Promise.all([1, 2].map(() => service.commit(user.id, { ...request, PreviewDigest: preview.Digest })));
        expect(results.map(r => r.Imported).sort()).toEqual([0, 1]);
        expect(await resolve('tagRepository').getAllTags(user.id)).toHaveLength(1);
    });
    it.each(['start_time', 'end_time', 'split_time'] as const)('preserves overnight intervals for %s reporting', async entryFillType => {
        const user = await createUser({ entryFillType });
        const bucket = await createBucket(user.id);
        const request = input(bucket), service = resolve('importService');
        const preview = await service.preview(user.id, request);
        expect(preview.EntryFillType).toBe(entryFillType);
        await service.commit(user.id, { ...request, PreviewDigest: preview.Digest });
        const rows = await resolve('entryRepository').getEntriesWithBucketOverlappingRange(user.id, DateTime.fromISO('2024-01-15', { zone: user.timezoneName }).toSeconds(), DateTime.fromISO('2024-01-17', { zone: user.timezoneName }).toSeconds());
        expect(rows).toHaveLength(1);
        expect(rows[0]!.end_time - rows[0]!.start_time).toBe(5400);
    });
    it('batch commits 20,001 entries and links without exceeding PostgreSQL parameter limits', async () => {
        const user = await createUser();
        const request = input(await createBucket(user.id));
        request.Csv = 'Project,Description,Start date,Start time,End date,End time,Tags\n' + Array.from({ length: 20001 }, (_, i) => `Work,Row ${i},2024-01-01,09:00,2024-01-01,10:00,focus`).join('\n');
        const service = resolve('importService');
        const preview = await service.preview(user.id, request);
        expect(preview.Ready).toBe(20001);
        expect(await service.commit(user.id, { ...request, PreviewDigest: preview.Digest })).toMatchObject({ Imported: 20001 });
        expect(await getDb().select().from(timeEntries).where(eq(timeEntries.user_id, user.id))).toHaveLength(20001);
        expect(await getDb().select().from(importRows).where(eq(importRows.user_id, user.id))).toHaveLength(20001);
    }, 60000);
    it('removes receipts with account deletion', async () => {
        const user = await createUser();
        await resolve('importRepository').addReceipts([{ user_id: user.id, fingerprint: 'a'.repeat(64) }]);
        await resolve('settingsRepository').deleteSettingsByUserId(user.id);
        await getDb().delete(users).where(eq(users.id, user.id));
        expect(await getDb().select().from(importRows).where(eq(importRows.user_id, user.id))).toHaveLength(0);
    });
    it('rejects mapping to another account before creating anything', async () => {
        const user = await createUser(), other = await createUser();
        const request = input(await createBucket(other.id));
        const service = resolve('importService');
        expect((await service.preview(user.id, request)).CanCommit).toBe(false);
        await expect(service.commit(user.id, request)).rejects.toThrow('another account');
    });
});
