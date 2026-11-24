import type { ITransactionManager } from "../interfaces/ITransactionManager";
import type { IDayRecordRepository } from "../repositories/interfaces/IDayRecordRepository";
import type { ITimezoneService } from "./interfaces/ITimezoneService";
import { affectedCacheDates, type CacheInterval } from "./affectedCacheDates";
import { MAX_ENTRY_DURATION_SECONDS } from "~~/shared/utils/entryBounds";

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
        });
    }

    async mutate<T>(userId: number, work: () => Promise<T>, scope?: () => Promise<CacheInterval[]>): Promise<T> {
        return await this.read(userId, async () => {
            // Invalidate before dependent deletes as cached instances may reference goals.
            await this.invalidate(userId, scope ? await scope() : undefined);
            return await work();
        });
    }

    async invalidate(userId: number, intervals?: CacheInterval[]): Promise<void> {
        if (intervals === undefined) {
            await this.dependencies.dayRecordRepository.invalidateCache(userId);
            return;
        }
        const timeline = await this.dependencies.timezoneService.getTimeline(userId);
        // An interval longer than an entry may last (a legacy entry, a timer
        // left running) can span years: its dates are one run, cleared by
        // range in one statement rather than listed day by day.
        const long = intervals.filter((interval) => interval.end - interval.start > MAX_ENTRY_DURATION_SECONDS);
        for (const { start, end } of long) {
            await this.dependencies.dayRecordRepository.deleteDayRecordsBetween(userId, timeline.dateAt(start, true), timeline.dateAt(end));
        }
        const short = intervals.filter((interval) => !long.includes(interval));
        await this.dependencies.dayRecordRepository.invalidateCache(userId, affectedCacheDates(timeline, short));
    }
}
