import type { IImportRepository } from "../repositories/interfaces/IImportRepository";
import type { IBucketRepository } from "../repositories/interfaces/IBucketRepository";
import type { ITagRepository } from "../repositories/interfaces/ITagRepository";
import type { ISettingsRepository } from "../repositories/interfaces/ISettingsRepository";
import type { ITransactionManager } from "../interfaces/ITransactionManager";
import type { DayCacheService } from "./DayCacheService";
import type { IImportService } from "./interfaces/IImportService";
import type { ImportEntry, ImportInput, ImportPreview, ImportResult } from "~~/shared/types/view/ImportView";
import { digest, normalizeTogglYielding, ImportValidationError } from "../imports/toggl";
import { planTargets, sourcesFor, type PlannedTarget } from "../imports/planner";
import type { CacheInterval } from "./affectedCacheDates";

const CACHE_RUN_GAP_SECONDS = 2 * 24 * 60 * 60;

/**
 * The rows' intervals merged where they overlap or lie within two days of
 * each other. Clearing the cached days in between as well is harmless (they
 * rebuild on read), and 100,000 rows become a few runs, a long one cleared
 * by date range, instead of a date walk per row.
 */
export function cacheRuns(rows: readonly ImportEntry[]): CacheInterval[] {
    const sorted = rows.map((r) => ({ start: r.StartTime, end: r.EndTime })).sort((a, b) => a.start - b.start);
    const runs: CacheInterval[] = [];
    for (const interval of sorted) {
        const last = runs.at(-1);
        if (last && interval.start <= last.end + CACHE_RUN_GAP_SECONDS) last.end = Math.max(last.end, interval.end);
        else runs.push(interval);
    }
    return runs;
}

interface Dependencies {
    importRepository: IImportRepository;
    bucketRepository: IBucketRepository;
    tagRepository: ITagRepository;
    settingsRepository: ISettingsRepository;
    transactionManager: ITransactionManager;
    dayCacheService: DayCacheService;
}
const chunks = <T>(values: T[], size = 1000): T[][] => Array.from({ length: Math.ceil(values.length / size) }, (_, i) => values.slice(i * size, (i + 1) * size));

export class ImportService implements IImportService {
    constructor(private dependencies: Dependencies) {}

    private async prepare(userId: number, input: ImportInput) {
        if (!input || typeof input.Csv !== "string") throw new ImportValidationError("Upload a Toggl Detailed CSV export.");
        // Parsed before the snapshot opens, so no connection waits on the CPU
        // work. A settings change after this read is caught by the digest, or
        // at the commit by the recheck under the lock.
        const settings = await this.readSettings(userId);
        const normalized = await normalizeTogglYielding(input.Csv, settings.zone, input.Options);
        return this.dependencies.transactionManager.runReadOnlySnapshot(() => this.prepareSnapshot(userId, input, normalized, settings));
    }

    private async prepareSnapshot(userId: number, input: ImportInput, normalized: Awaited<ReturnType<typeof normalizeTogglYielding>>, { zone, entryFillType }: { zone: string; entryFillType: string }) {
        const d = this.dependencies;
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
        // Stable across new receipts/retries; changes to settings or reviewed content require another preview.
        const planDigest = digest([userId, input.Csv, input.Options, bucketPlan, tagPlan, zone, entryFillType]);
        return { ...normalized, alreadyImported, sources, bucketPlan, tagPlan, mappingError, discovery, zone, entryFillType, planDigest };
    }

    /** The settings an import is read and reviewed under. */
    private async readSettings(userId: number) {
        const timezone = await this.dependencies.settingsRepository.getUserTimezone(userId);
        const settings = await this.dependencies.settingsRepository.getSettingsByUserId(userId);
        return { zone: timezone?.timezoneName ?? "America/New_York", entryFillType: settings?.entry_fill_type ?? "end_time" };
    }

    private async existing(userId: number, hashes: string[]): Promise<Set<string>> {
        const found = new Set<string>();
        for (const batch of chunks(hashes)) for (const hash of await this.dependencies.importRepository.existing(userId, batch)) found.add(hash);
        return found;
    }

    async preview(userId: number, input: ImportInput): Promise<ImportPreview> {
        const plan = await this.prepare(userId, input);
        // The snapshot's receipts, so the counts agree with the mapping check.
        const existing = plan.alreadyImported;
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
        let pending: ImportEntry[] = [];
        let skipped = 0;
        // The account's cache lock serializes this with every other scoring
        // write and with day-cache reads: two confirmations cannot both claim a
        // row, and no reader can cache a day computed without these entries.
        return await d.dayCacheService.mutate(userId, async () => {
            if (!pending.length) return { Imported: 0, Skipped: skipped };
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
            return { Imported: pending.length, Skipped: skipped };
        }, async () => {
            // Runs under the lock, before the write. A settings change may have
            // committed since \`prepare\` read them; the rows were read in that zone.
            const current = await this.readSettings(userId);
            if (current.zone !== plan.zone || current.entryFillType !== plan.entryFillType)
                throw new ImportValidationError("The import or your settings changed. Review a fresh preview before confirming.");
            // Recheck the receipts, since another confirmation may have claimed
            // rows after the preview, and clear only the cached days the
            // remaining rows touch.
            const existing = await this.existing(userId, plan.entries.map((r) => r.Fingerprint));
            pending = plan.entries.filter((r) => !existing.has(r.Fingerprint));
            skipped = plan.duplicates + existing.size;
            return cacheRuns(pending);
        });
    }
}
