import { beforeEach, describe, expect, it, vi } from "vitest";
import { ImportService } from "~~/app/utils/server/services/ImportService";
import { mockBucketRepository, mockTagRepository, mockSettingsRepository, mockTransactionManager, mockDayRecordRepository, mockDayRecordService } from "../helpers/mocks";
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
        lockUser: vi.fn(), existing: vi.fn().mockResolvedValue([]), addReceipts: vi.fn(), createCatalog: vi.fn().mockResolvedValue(20),
        insertEntries: vi.fn().mockResolvedValue([100]), insertTags: vi.fn(), cachedDates: vi.fn().mockResolvedValue(['2024-01-01']),
    };
    const d = { importRepository, bucketRepository: mockBucketRepository(), tagRepository: mockTagRepository(), settingsRepository: mockSettingsRepository(), transactionManager: mockTransactionManager(), dayRecordRepository: mockDayRecordRepository(), dayRecordService: mockDayRecordService() };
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
    it('previews without writes, commits all writes in a transaction, refreshes cache afterwards', async () => {
        const { d, service } = context;
        const preview = await service.preview(1, input);
        expect(preview).toMatchObject({ CanCommit: true, Ready: 1, Timezone: 'America/New_York' });
        expect(d.transactionManager.run).not.toHaveBeenCalled();
        let inside = false;
        vi.mocked(d.transactionManager.run).mockImplementation(async callback => { inside = true; const value = await callback(); inside = false; return value; });
        vi.mocked(d.importRepository.insertEntries).mockImplementation(async rows => {
            expect(inside).toBe(true); expect(rows[0]!.end_time - rows[0]!.start_time).toBe(7200); return [100];
        });
        vi.mocked(d.dayRecordService.getDayRecord).mockImplementation(async () => { expect(inside).toBe(false); return { totalPercentage: null, goalStatuses: [] }; });
        expect(await service.commit(1, { ...input, PreviewDigest: preview.Digest })).toMatchObject({ Imported: 1, CacheRefreshed: true });
        expect(d.importRepository.insertTags).toHaveBeenCalledWith([{ entry_id: 100, tag_id: 8 }]);
        expect(d.dayRecordRepository.deleteDayRecordsByUserId).toHaveBeenCalledWith(1);
        expect(d.dayRecordService.getDayRecord).toHaveBeenCalledTimes(3);
        const refreshed = vi.mocked(d.dayRecordService.getDayRecord).mock.calls.map(call => call[1].toISODate());
        expect(refreshed).toEqual(expect.arrayContaining(['2024-01-01', '2024-01-02', '2024-01-03']));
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
        expect(d.importRepository.lockUser).toHaveBeenCalledWith(1);
        expect(d.importRepository.createCatalog).not.toHaveBeenCalled();
        expect(d.importRepository.addReceipts).not.toHaveBeenCalled();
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
    it('reports post-commit refresh failures without claiming the import failed', async () => {
        const { d, service } = context;
        vi.mocked(d.dayRecordService.getDayRecord).mockRejectedValue(new Error('cache temporarily unavailable'));
        const preview = await service.preview(1, input);
        expect(await service.commit(1, { ...input, PreviewDigest: preview.Digest })).toMatchObject({ Imported: 1, CacheRefreshed: false });
    });
});
