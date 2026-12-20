import type { ITransactionManager } from "../interfaces/ITransactionManager";
import type { IDayRecordRepository } from "../repositories/interfaces/IDayRecordRepository";
import type { ITimezoneService } from "./interfaces/ITimezoneService";
import { affectedCacheDates, type CacheInterval } from "./affectedCacheDates";
import { MAX_ENTRY_DURATION_SECONDS } from "~~/shared/utils/entryBounds";

// Mutation callers report ordinary refusals as false, null, or a failed result.
function wasRefused(result: unknown): boolean {
    if (result === false || result === null) return true;
    if (typeof result !== "object" || result == null) return false;
    return ("Success" in result && result.Success === false)
        || ("success" in result && result.success === false);
}

/** Serializes scoring writes and reads for an account, including lazy publication. */
interface Dependencies {
        transactionManager: ITransactionManager;
        dayRecordRepository: IDayRecordRepository;
        timezoneService: ITimezoneService;
}

export class DayCacheService {
    private dependencies: Dependencies;
    constructor({ transactionManager, dayRecordRepository, timezoneService }: Dependencies) {
        this.dependencies = { transactionManager, dayRecordRepository, timezoneService };
    }

    async read<T>(userId: number, work: () => Promise<T>): Promise<T> {
        return await this.dependencies.transactionManager.run(async () => {
            await this.dependencies.dayRecordRepository.lockUserCache(userId);
            return await work();
        }, userId);
    }

    async mutate<T>(userId: number, work: () => Promise<T>, scope?: () => Promise<CacheInterval[]>): Promise<T> {
        return await this.read(userId, async () => {
            // Snapshot intervals before a source row can move or disappear.
            const intervals = await scope?.();
            const result = await work();
            if (!wasRefused(result)) await this.invalidate(userId, intervals);
            return result;
        });
    }

    async invalidate(userId: number, intervals?: CacheInterval[]): Promise<void> {
        if (intervals === undefined) {
            await this.dependencies.dayRecordRepository.invalidateCache(userId);
            return;
        }
        if (intervals.length === 0) return;
        const timeline = await this.dependencies.timezoneService.getTimeline(userId);
        // An interval longer than an entry may last (a legacy entry, a timer
        // left running) can span years: its dates are one run, cleared by
        // range in one statement rather than listed day by day.
        const long = intervals.filter((interval) => interval.end - interval.start > MAX_ENTRY_DURATION_SECONDS);
        for (const { start, end } of long) {
            await this.dependencies.dayRecordRepository.deleteDayRecordsBetween(userId, timeline.dateAt(start, true), timeline.dateAt(end));
        }
        const short = intervals.filter((interval) => !long.includes(interval));
        if (short.length > 0) {
            await this.dependencies.dayRecordRepository.invalidateCache(userId, affectedCacheDates(timeline, short));
        }
    }
}
