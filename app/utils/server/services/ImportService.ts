import { DateTime } from "luxon";
import type { IImportRepository } from "../repositories/interfaces/IImportRepository";
import type { IBucketRepository } from "../repositories/interfaces/IBucketRepository";
import type { ITagRepository } from "../repositories/interfaces/ITagRepository";
import type { ISettingsRepository } from "../repositories/interfaces/ISettingsRepository";
import type { IDayRecordRepository } from "../repositories/interfaces/IDayRecordRepository";
import type { ITransactionManager } from "../interfaces/ITransactionManager";
import type { IDayRecordService } from "./interfaces/IDayRecordService";
import type { IImportService } from "./interfaces/IImportService";
import type { ImportInput, ImportPreview, ImportResult } from "~~/shared/types/view/ImportView";
import { digest, normalizeToggl, ImportValidationError } from "../imports/toggl";
import { planTargets, sourcesFor, type PlannedTarget } from "../imports/planner";

interface Dependencies {
    importRepository: IImportRepository;
    bucketRepository: IBucketRepository;
    tagRepository: ITagRepository;
    settingsRepository: ISettingsRepository;
    transactionManager: ITransactionManager;
    dayRecordRepository: IDayRecordRepository;
    dayRecordService: IDayRecordService;
}
const chunks = <T>(values: T[], size = 1000): T[][] => Array.from({ length: Math.ceil(values.length / size) }, (_, i) => values.slice(i * size, (i + 1) * size));

export class ImportService implements IImportService {
    constructor(private dependencies: Dependencies) {}

    private async prepare(userId: number, input: ImportInput) {
        return this.dependencies.transactionManager.runReadOnlySnapshot(() => this.prepareSnapshot(userId, input));
    }

    private async prepareSnapshot(userId: number, input: ImportInput) {
        if (!input || typeof input.Csv !== "string") throw new ImportValidationError("Upload a Toggl Detailed CSV export.");
        const d = this.dependencies;
        const timezone = await d.settingsRepository.getUserTimezone(userId);
        const settings = await d.settingsRepository.getSettingsByUserId(userId);
        const zone = timezone?.timezoneName ?? "America/New_York";
        const normalized = normalizeToggl(input.Csv, zone, input.Options);
        const sources = sourcesFor(normalized.entries);
        if (sources.Projects.length + sources.Tags.length > 2000) throw new ImportValidationError("At most 2,000 distinct projects and tags may be mapped in one import.");
        const alreadyImported = await this.existing(userId, normalized.entries.map(r => r.Fingerprint));
        const needed = sourcesFor(normalized.entries.filter(r => !alreadyImported.has(r.Fingerprint)));
        const buckets = [...await d.bucketRepository.getActiveBuckets(userId), ...await d.bucketRepository.getDeletedBuckets(userId)];
        const tags = await d.tagRepository.getAllTags(userId);
        let bucketPlan: PlannedTarget[] = [], tagPlan: PlannedTarget[] = [], mappingError: string | null = null;
        const discovery = input.Buckets === undefined && input.Tags === undefined;
        try {
            if (!discovery) {
                bucketPlan = planTargets(sources.Projects, input.Buckets, buckets, new Set(needed.Projects));
                tagPlan = planTargets(sources.Tags, input.Tags, tags, new Set(needed.Tags));
            }
        } catch (e) { mappingError = (e as Error).message; }
        const entryFillType = settings?.entry_fill_type ?? "end_time";
        // Stable across new receipts/retries; changes to settings or reviewed content require another preview.
        const planDigest = digest([userId, input.Csv, input.Options, bucketPlan, tagPlan, zone, entryFillType]);
        return { ...normalized, sources, bucketPlan, tagPlan, mappingError, discovery, zone, entryFillType, planDigest };
    }

    private async existing(userId: number, hashes: string[]): Promise<Set<string>> {
        const found = new Set<string>();
        for (const batch of chunks(hashes)) for (const hash of await this.dependencies.importRepository.existing(userId, batch)) found.add(hash);
        return found;
    }

    async preview(userId: number, input: ImportInput): Promise<ImportPreview> {
        const plan = await this.prepare(userId, input);
        const existing = await this.existing(userId, plan.entries.map((r) => r.Fingerprint));
        const ready = plan.entries.filter((r) => !existing.has(r.Fingerprint));
        const needed = sourcesFor(ready);
        return {
            PendingProjects: needed.Projects, PendingTags: needed.Tags,
            ...plan.sources, Rows: plan.rows, Ready: ready.length, Duplicates: plan.duplicates + existing.size,
            ErrorCount: plan.errorCount + (plan.mappingError ? 1 : 0),
            Errors: [...plan.errors, ...(plan.mappingError ? [plan.mappingError] : [])], Samples: ready.slice(0, 20),
            Timezone: plan.zone, EntryFillType: plan.entryFillType, Digest: plan.planDigest,
            CanCommit: !plan.discovery && plan.errorCount === 0 && !plan.mappingError,
        };
    }

    async commit(userId: number, input: ImportInput): Promise<ImportResult> {
        const d = this.dependencies;
        const plan = await this.prepare(userId, input);
        if (plan.discovery) throw new ImportValidationError("Review the mappings before confirming.");
        if (plan.errorCount || plan.mappingError) throw new ImportValidationError(plan.errors[0] ?? plan.mappingError!);
        if (input.PreviewDigest !== plan.planDigest) throw new ImportValidationError("The import or your settings changed. Review a fresh preview before confirming.");
        let cachedDates: string[] = [];
        const affectedDays = new Set<number>();
        const result = await d.transactionManager.run(async () => {
            await d.importRepository.lockUser(userId);
            // Recheck within the transaction/lock: two confirmations cannot both claim a row.
            const existing = await this.existing(userId, plan.entries.map((r) => r.Fingerprint));
            const pending = plan.entries.filter((r) => !existing.has(r.Fingerprint));
            const skipped = plan.duplicates + existing.size;
            if (!pending.length) return { Imported: 0, Skipped: skipped, CacheRefreshed: true };
            // Conservative UTC date envelope covering every possible user timezone.
            // Deduplicate as integer days before allocating Luxon dates for a large CSV.
            for (const row of pending) {
                for (let day = Math.floor(row.StartTime / 86400) - 1; day <= Math.floor(row.EndTime / 86400) + 1; day++) affectedDays.add(day);
            }
            const buckets = new Map<string, number>(), tags = new Map<string, number>();
            const used = sourcesFor(pending);
            // A disjoint import may have created codes since the preview snapshot.
            planTargets(plan.sources.Projects, input.Buckets,
                [...await d.bucketRepository.getActiveBuckets(userId), ...await d.bucketRepository.getDeletedBuckets(userId)], new Set(used.Projects));
            planTargets(plan.sources.Tags, input.Tags, await d.tagRepository.getAllTags(userId), new Set(used.Tags));
            for (const [kind, targets, needed, output] of [
                ["bucket", plan.bucketPlan, used.Projects, buckets], ["tag", plan.tagPlan, used.Tags, tags],
            ] as const) {
                for (const target of targets) {
                    if (!needed.includes(target.Source)) continue;
                    const id = target.ExistingId ?? await d.importRepository.createCatalog(userId, kind, target.Create!);
                    output.set(target.Source, id);
                }
            }
            for (const batch of chunks(pending)) {
                await d.importRepository.addReceipts(batch.map((r) => ({ user_id: userId, fingerprint: r.Fingerprint })));
                // Keep the original interval, exactly as EntryService.createEntry does. Reporting applies entry_fill_type.
                const ids = await d.importRepository.insertEntries(batch.map((r) => ({
                    user_id: userId, time_bucket_id: buckets.get(r.Project)!, description: r.Description || null, start_time: r.StartTime, end_time: r.EndTime,
                })));
                const links = batch.flatMap((r, i) => [...new Set(r.Tags.map((t) => tags.get(t)!))].map((id) => ({ entry_id: ids[i]!, tag_id: id })));
                for (const linksBatch of chunks(links)) await d.importRepository.insertTags(linksBatch);
            }
            // Invalidate atomically too: a crash after commit must never leave pre-import percentages cached.
            cachedDates = await d.importRepository.cachedDates(userId);
            await d.dayRecordRepository.deleteDayRecordGoalInstancesByUserId(userId);
            await d.dayRecordRepository.deleteDayRecordsByUserId(userId);
            return { Imported: pending.length, Skipped: skipped, CacheRefreshed: true };
        });
        // Also refresh every affected date, including caches created by another tab
        // during the transaction. Match EntryService's force-refresh write path.
        // The service calculates actual percentages; never seed placeholder zeroes.
        try {
            const dates = new Set([...cachedDates, ...[...affectedDays].map(day => DateTime.fromSeconds(day * 86400, { zone: "utc" }).toISODate()!)]);
            for (const date of dates) await d.dayRecordService.getDayRecord(userId, DateTime.fromISO(date, { zone: plan.zone }), true);
        } catch { result.CacheRefreshed = false; } // Data committed; retrying remains safe. Missing caches self-heal.
        return result;
    }
}
