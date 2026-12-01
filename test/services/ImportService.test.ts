import { beforeEach, describe, expect, it, vi } from "vitest";
import { ImportService } from "~~/app/utils/server/services/ImportService";
import { mockBucketRepository, mockTagRepository, mockSettingsRepository, mockTransactionManager, mockDayRecordRepository, mockTimezoneService } from "../helpers/mocks";
import { DayCacheService } from "~~/app/utils/server/services/DayCacheService";
import { DateTime } from "luxon";
import type { IImportRepository } from "~~/app/utils/server/repositories/interfaces/IImportRepository";
import type { ImportInput } from "~~/shared/types/view/ImportView";

const input: ImportInput = {
    Csv: 'Project,Description,Start date,Start time,End date,End time,Tags\nWork,Notes,2024-01-01,23:00,2024-01-02,01:00,focus',
    Options: { DateFormat: 'yyyy-MM-dd', IncludeClient: false, Overlap: 'reject' },
    Buckets: [{ Source: '["Work"]', Create: { name: 'Work', code: 'WRK', color: '#3366cc' } }],
    Tags: [{ Source: 'focus', ExistingId: 8 }],
};
function setup() {
    const importRepository: IImportRepository = {
        existing: vi.fn().mockResolvedValue([]), addReceipts: vi.fn(), createCatalog: vi.fn().mockResolvedValue(20),
        insertEntries: vi.fn().mockResolvedValue([100]), insertTags: vi.fn(),
    };
    const transactionManager = mockTransactionManager(), dayRecordRepository = mockDayRecordRepository();
    const dayCacheService = new DayCacheService({ transactionManager, dayRecordRepository, timezoneService: mockTimezoneService() });
    const d = { importRepository, bucketRepository: mockBucketRepository(), tagRepository: mockTagRepository(), settingsRepository: mockSettingsRepository(), transactionManager, dayRecordRepository, dayCacheService };
    vi.mocked(d.settingsRepository.getUserTimezone).mockResolvedValue({ timezoneId: 1, timezoneName: 'America/New_York' });
    vi.mocked(d.settingsRepository.getSettingsByUserId).mockResolvedValue(null);
    vi.mocked(d.bucketRepository.getActiveBuckets).mockResolvedValue([]);
    vi.mocked(d.bucketRepository.getDeletedBuckets).mockResolvedValue([]);
    vi.mocked(d.tagRepository.getAllTags).mockResolvedValue([{ id: 8, user_id: 1, name: 'Focus', code: 'FOC', color: '#3366cc' }]);
    return { d, service: new ImportService(d) };
}
let context: ReturnType<typeof setup>;
beforeEach(() => { context = setup(); });
describe('ImportService', () => {
    it('previews without writes, then commits under the cache lock, clearing the days the rows touch before commit', async () => {
        const { d, service } = context;
        const preview = await service.preview(1, input);
        expect(preview).toMatchObject({ CanCommit: true, Ready: 1, Timezone: 'America/New_York' });
        expect(d.transactionManager.run).not.toHaveBeenCalled();
        const order: string[] = [];
        vi.mocked(d.dayRecordRepository.lockUserCache).mockImplementation(async () => { order.push('lock'); });
        vi.mocked(d.importRepository.existing).mockImplementation(async () => { order.push('existing'); return []; });
        vi.mocked(d.dayRecordRepository.invalidateCache).mockImplementation(async () => { order.push('invalidate'); });
        vi.mocked(d.importRepository.insertEntries).mockImplementation(async rows => {
            order.push('insert'); expect(rows[0]!.end_time - rows[0]!.start_time).toBe(7200); return [100];
        });
        expect(await service.commit(1, { ...input, PreviewDigest: preview.Digest })).toEqual({ Imported: 1, Skipped: 0 });
        expect(d.importRepository.insertTags).toHaveBeenCalledWith([{ entry_id: 100, tag_id: 8 }]);
        // The commit's prepare reads receipts once before the lock; the recheck comes after it.
        expect(order.slice(order.indexOf('lock'))).toEqual(['lock', 'existing', 'insert', 'invalidate']);
        expect(d.dayRecordRepository.invalidateCache).toHaveBeenCalledWith(1, ['2024-01-01', '2024-01-02']);
    });
    it('rejects unreviewed or changed input and foreign mappings before writes', async () => {
        const { d, service } = context;
        await expect(service.commit(1, input)).rejects.toThrow('fresh preview');
        const preview = await service.preview(1, input);
        await expect(service.commit(1, { ...input, Csv: input.Csv.replace('Notes', 'Changed'), PreviewDigest: preview.Digest })).rejects.toThrow('fresh preview');
        await expect(service.commit(1, { ...input, Tags: [{ Source: 'focus', ExistingId: 99 }] })).rejects.toThrow('another account');
        expect(d.transactionManager.run).not.toHaveBeenCalled();
    });
    it('rechecks duplicate receipts under the transaction lock and creates nothing on a retry', async () => {
        const { d, service } = context;
        const preview = await service.preview(1, input);
        vi.mocked(d.importRepository.existing).mockResolvedValue([preview.Samples[0]!.Fingerprint]);
        expect(await service.commit(1, { ...input, PreviewDigest: preview.Digest })).toMatchObject({ Imported: 0, Skipped: 1 });
        expect(d.dayRecordRepository.lockUserCache).toHaveBeenCalledWith(1);
        // No row left to write, so no cached day is cleared.
        expect(d.dayRecordRepository.invalidateCache).not.toHaveBeenCalled();
        expect(d.importRepository.createCatalog).not.toHaveBeenCalled();
        expect(d.importRepository.addReceipts).not.toHaveBeenCalled();
    });
    it('clears cached days by merged runs of the imported rows, not row by row', async () => {
        const { d, service } = context;
        const row = (date: string) => `\nWork,Notes ${date},${date},09:00,${date},10:00,focus`;
        // 40 consecutive days, then one row far away.
        const days = Array.from({ length: 40 }, (_, i) => DateTime.fromISO('2024-03-01').plus({ days: i }).toISODate()!);
        const many = { ...input, Csv: input.Csv + days.map(row).join('') + row('2024-06-01') };
        const preview = await service.preview(1, many);
        expect(await service.commit(1, { ...many, PreviewDigest: preview.Digest })).toMatchObject({ Imported: 42 });
        expect(d.dayRecordRepository.deleteDayRecordsBetween).toHaveBeenCalledTimes(1);
        expect(d.dayRecordRepository.deleteDayRecordsBetween).toHaveBeenCalledWith(1, '2024-03-01', '2024-04-09');
        expect(d.dayRecordRepository.invalidateCache).toHaveBeenCalledWith(1, ['2024-01-01', '2024-01-02', '2024-06-01']);
    });
    it('refuses a confirmation whose settings changed while it waited for the lock', async () => {
        const { d, service } = context;
        const preview = await service.preview(1, input);
        // The commit's own prepare still reads the old zone; the change commits before the lock is granted.
        vi.mocked(d.dayRecordRepository.lockUserCache).mockImplementation(async () => {
            vi.mocked(d.settingsRepository.getUserTimezone).mockResolvedValue({ timezoneId: 2, timezoneName: 'America/Chicago' });
        });
        await expect(service.commit(1, { ...input, PreviewDigest: preview.Digest })).rejects.toThrow('settings changed');
        expect(d.importRepository.insertEntries).not.toHaveBeenCalled();
        expect(d.dayRecordRepository.invalidateCache).not.toHaveBeenCalled();
    });
    it('reads receipts once for a preview, so its counts match its mapping check', async () => {
        const { d, service } = context;
        await service.preview(1, input);
        expect(d.importRepository.existing).toHaveBeenCalledTimes(1);
    });
    it('discovery previews have no false mapping error but cannot commit', async () => {
        const { service } = context;
        const discovery = { Csv: input.Csv, Options: input.Options };
        const preview = await service.preview(1, discovery);
        expect(preview).toMatchObject({ ErrorCount: 0, Errors: [], CanCommit: false });
        await expect(service.commit(1, { ...discovery, PreviewDigest: preview.Digest })).rejects.toThrow('mappings');
    });
    it('does not require new codes for duplicate-only sources after a catalog rename', async () => {
        const { service, d } = context;
        const preview = await service.preview(1, input);
        vi.mocked(d.importRepository.existing).mockResolvedValue([preview.Samples[0]!.Fingerprint]);
        const duplicate = { ...input, Buckets: [{ Source: '["Work"]', Create: { name: 'Work', code: '', color: '#3366cc' } }] };
        const reviewed = await service.preview(1, duplicate);
        expect(reviewed.CanCommit).toBe(true);
        expect(reviewed.PendingProjects).toEqual([]);
        expect(reviewed.PendingTags).toEqual([]);
        expect(await service.commit(1, { ...duplicate, PreviewDigest: reviewed.Digest })).toMatchObject({ Imported: 0, Skipped: 1 });
        expect(d.importRepository.createCatalog).not.toHaveBeenCalled();
    });
    it('refuses all rows if any row has an error', async () => {
        const { d, service } = context;
        const bad = { ...input, Csv: input.Csv + '\nWork,Bad,2024-03-10,02:30,2024-03-10,04:00,focus' };
        const preview = await service.preview(1, bad);
        expect(preview.CanCommit).toBe(false);
        await expect(service.commit(1, { ...bad, PreviewDigest: preview.Digest })).rejects.toThrow('DST gap');
        expect(d.transactionManager.run).not.toHaveBeenCalled();
    });
    it('refuses rows outside the entry limits', async () => {
        const { service } = context;
        const old = { ...input, Csv: input.Csv + '\nWork,Old,1999-12-30,09:00,1999-12-30,10:00,focus\nWork,Long,2024-02-01,09:00,2024-03-05,09:00,focus' };
        const preview = await service.preview(1, old);
        expect(preview.CanCommit).toBe(false);
        expect(preview.Errors).toEqual([
            'Record 3: Entries cannot start before the year 2000.',
            'Record 4: An entry cannot be longer than 31 days.',
        ]);
    });
});
