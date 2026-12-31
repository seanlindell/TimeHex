import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { describe, it, expect, vi } from "vitest";
import { DateTime } from "luxon";
import { eq, sql } from "drizzle-orm";
import { getDb } from "~~/shared/db";
import { settings, userTimezoneHistory, users } from "~~/shared/db/schema";
import { createUser, createBucket, createDayRecord, createEntry, createGoal, timezoneIdFor } from "../helpers/factories";
import { resolve } from "../helpers/container";
import type { AccountDeletionOutcome } from "~~/app/utils/server/services/interfaces/IUserService";
import { countRows, query, waitForBlockedStatement } from "../helpers/database";

const seconds = (iso: string) => DateTime.fromISO(iso, { zone: "utc" }).toSeconds();

describe("timezone-history reports", () => {
    it.each([
        ["Asia/Kolkata", "Asia/Calcutta"],
        ["Asia/Kolkata", "  asia/kolkata  "],
        ["Europe/Kyiv", "Europe/Kiev"],
        ["Africa/Asmara", "Africa/Asmera"],
        ["America/Atikokan", "America/Coral_Harbour"],
        ["Pacific/Chuuk", "Pacific/Truk"],
        ["Pacific/Pohnpei", "Pacific/Ponape"],
        ["UTC", "GMT"],
        ["UTC", "Etc/UTC"],
        ["America/New_York", "US/Eastern"],
    ])("resolves %s and %s to one canonical catalog row", async (canonical, requested) => {
        const id = await timezoneIdFor(canonical);
        expect(await resolve("timezoneRepository").getTimezoneByName(canonical)).toEqual({ id, name: canonical });
        expect(await resolve("timezoneRepository").getTimezoneByName(requested)).toEqual({ id, name: canonical });
    });

    it.each(["", "Mars/Olympus", "+05:30"])("does not resolve %j to a catalog row", async (requested) => {
        expect(await resolve("timezoneRepository").getTimezoneByName(requested)).toBeNull();
    });

    it("keeps a legacy zone ID, history and cache when updating to its alias", async () => {
        const user = await createUser({ timezone: "Asia/Calcutta" });
        const timezones = resolve("timezoneRepository");
        await timezones.createTimezoneHistory({
            user_id: user.id, timezone_id: user.timezoneId, changed_at: 0, changed_by: "signup",
        });
        const cachedId = await createDayRecord(user.id, { date: "2025-03-01" });
        const settings = resolve("settingsService");

        expect(await settings.updateTimezoneByName(user.id, user.username, "Asia/Kolkata")).toMatchObject({ Success: true });
        expect(await settings.getUserTimezone(user.id)).toEqual({ TimezoneId: user.timezoneId, TimezoneName: "Asia/Calcutta" });
        expect(await timezones.getTimezoneHistory(user.id)).toEqual([{ changed_at: 0, zone: "Asia/Calcutta" }]);
        expect(await query(sql`SELECT id FROM day_records WHERE user_id = ${user.id}`)).toEqual([{ id: cachedId }]);
    });

    it("signup records its chosen zone with settings, and rolls it back if a later write fails", async () => {
        const input = { username: "signup", email: `${randomUUID()}@integration.test`, password: "already-hashed", emailVerified: true, timezone: "America/Chicago" };
        const userId = await resolve("userService").createUser(input, true);
        const rows = await resolve("timezoneRepository").getTimezoneHistory(userId);
        expect(rows).toEqual([{ changed_at: 0, zone: "America/Chicago" }]);
        const clock = await resolve("timezoneService").getTimeline(userId);
        expect(clock.bounds("2023-11-14").dayStart).toBe(seconds("2023-11-14T06:00Z"));
        const bucketId = await createBucket(userId);
        await createGoal(userId, { bucketIds: [bucketId] });
        await createEntry(userId, { bucketId, startTime: seconds("2023-11-15T04:00Z"), endTime: seconds("2023-11-15T05:30Z") });
        const record = await resolve("dayRecordService").getDayRecordsForRange(userId, "2023-11-14", "2023-11-15");
        expect(record[0]!.goalStatuses[0]!.duration).toBe(5400);
        expect(record[1]!.goalStatuses[0]!.duration).toBe(0);

        const email = `${randomUUID()}@integration.test`;
        const insert = vi.spyOn(resolve("dashboardWidgetRepository"), "insertWidgets").mockRejectedValueOnce(new Error("dashboard failed"));
        try {
            await expect(resolve("userService").createUser({ ...input, email }, true)).rejects.toThrow("dashboard failed");
        } finally {
            insert.mockRestore();
        }
        expect(await getDb().select().from(users).where(eq(users.email, email))).toEqual([]);
        // No orphan history/settings survive the rollback (their FKs also enforce this).
    });

    it("uses the settings zone when a legacy account has no history", async () => {
        const user = await createUser({ timezone: "Asia/Tokyo" });
        const clock = await resolve("timezoneService").getTimeline(user.id);
        expect(clock.bounds("2023-11-14").dayStart).toBe(seconds("2023-11-13T15:00Z"));
    });

    it("evicts a closed cache when a rounded zone change reopens midnight", async () => {
        const user = await createUser({ timezone: "America/Los_Angeles" });
        const bucketId = await createBucket(user.id);
        await createGoal(user.id, { bucketIds: [bucketId] });
        const midnight = seconds("2023-11-15T08:00Z");
        await createEntry(user.id, { bucketId, startTime: midnight - 600, endTime: midnight });
        try {
            vi.useFakeTimers({ toFake: ["Date"] });
            vi.setSystemTime(new Date(midnight * 1000 + 400));
            await resolve("dayRecordService").getDayRecordsForRange(user.id, "2023-11-14", "2023-11-14");
            expect(await query(sql`SELECT id FROM day_records WHERE user_id = ${user.id}`)).toHaveLength(1);
            vi.setSystemTime(new Date(midnight * 1000 + 600));
            await resolve("settingsService").updateTimezoneByName(user.id, user.username, "Pacific/Honolulu");
            expect(await query(sql`SELECT id FROM day_records WHERE user_id = ${user.id}`)).toEqual([]);
            expect((await resolve("timezoneService").getTimeline(user.id)).bounds("2023-11-14").nextDayStart).toBe(midnight + 7200);
        } finally { vi.useRealTimers(); }
    });

    it("serializes a zone write with an in-flight publication for the date it will evict", async () => {
        const user = await createUser({ timezone: "America/Los_Angeles" });
        const bucketId = await createBucket(user.id);
        await createGoal(user.id, { bucketIds: [bucketId] });
        const midnight = seconds("2023-11-15T08:00Z");
        const date = "2023-11-14";
        await createEntry(user.id, { bucketId, startTime: midnight - 600, endTime: midnight });

        let parentReady!: (date: string) => void;
        let resume!: () => void;
        const parent = new Promise<string>((resolve) => { parentReady = resolve; });
        const gate = new Promise<void>((resolve) => { resume = resolve; });
        const repo = resolve("dayRecordRepository");
        const insert = repo.createDayRecords.bind(repo);
        const spy = vi.spyOn(repo, "createDayRecords").mockImplementationOnce(async (rows) => {
            const inserted = await insert(rows);
            parentReady(rows[0]!.date);
            await gate;
            return inserted;
        });

        vi.useFakeTimers({ toFake: ["Date"] });
        vi.setSystemTime(new Date(midnight * 1000 + 400));
        const report = resolve("dayRecordService").getDayRecordsForRange(user.id, date, date);
        const settingsService = resolve("settingsService");
        let change: ReturnType<typeof settingsService.updateTimezoneByName> | undefined;
        try {
            // The old zone has closed this date and inserted the cache parent.
            expect(await Promise.race([parent, report])).toBe(date);

            // The rounded change takes effect at the prior zone's midnight
            // and reopens that same date in Honolulu.
            vi.setSystemTime(new Date(midnight * 1000 + 600));
            change = settingsService.updateTimezoneByName(user.id, user.username, "Pacific/Honolulu");
            await waitForBlockedStatement("pg_advisory_xact_lock");
            resume();

            const [, result] = await Promise.all([report, change]);
            expect(result.Success).toBe(true);
            expect(await query(sql`SELECT id FROM day_records WHERE user_id = ${user.id} AND date = ${date}`)).toEqual([]);
        } finally {
            resume();
            await Promise.allSettled([report, change]);
            spy.mockRestore();
            vi.useRealTimers();
        }
    });

    it("lets an account delete wait for a zone change instead of deadlocking over the day cache", async () => {
        const user = await createUser({ timezone: "America/Chicago" });
        const bucketId = await createBucket(user.id);
        await createGoal(user.id, { bucketIds: [bucketId] });
        await createEntry(user.id, { bucketId, startTime: seconds("2023-11-14T12:00Z"), endTime: seconds("2023-11-14T13:00Z") });
        await resolve("dayRecordService").getDayRecordsForRange(user.id, "2023-11-14", "2023-11-15");
        expect(await countRows(sql`SELECT COUNT(*) AS count FROM day_records WHERE user_id = ${user.id}`)).toBeGreaterThan(0);

        const settingsRepo = resolve("settingsRepository");
        const lockedRead = settingsRepo.getSettingsByUserIdForUpdate.bind(settingsRepo);
        let reached!: () => void;
        let proceed!: () => void;
        const holding = new Promise<void>((r) => { reached = r; });
        const gate = new Promise<void>((r) => { proceed = r; });
        // The zone change holds the account's cache lock and its settings row.
        const spy = vi.spyOn(settingsRepo, "getSettingsByUserIdForUpdate").mockImplementationOnce(async (id) => {
            const row = await lockedRead(id);
            reached();
            await gate;
            return row;
        });
        const change = resolve("settingsService").updateTimezoneByName(user.id, user.username, "America/Los_Angeles");
        let deleting: Promise<AccountDeletionOutcome> | undefined;
        try {
            await holding;
            deleting = resolve("userService").deleteAccount(user.id);
            await waitForBlockedStatement("pg_advisory_xact_lock");
        } finally {
            proceed();
            await Promise.allSettled([change, deleting]);
            spy.mockRestore();
        }

        expect((await change).Success).toBe(true);
        expect(await deleting!).toEqual({ AppleAccessRemains: false });
        expect(await countRows(sql`SELECT COUNT(*) AS count FROM users WHERE id = ${user.id}`)).toBe(0);
        expect(await countRows(sql`SELECT COUNT(*) AS count FROM day_records WHERE user_id = ${user.id}`)).toBe(0);
    });

    it("makes a cache invalidation wait for a refresh of the same day", async () => {
        const user = await createUser({ timezone: "America/Chicago" });
        const bucketId = await createBucket(user.id);
        await createGoal(user.id, { bucketIds: [bucketId] });
        await createEntry(user.id, { bucketId, startTime: seconds("2023-11-14T12:00Z"), endTime: seconds("2023-11-14T13:00Z") });
        const service = resolve("dayRecordService");
        await service.getDayRecordsForRange(user.id, "2023-11-14", "2023-11-14");

        const settingsRepo = resolve("settingsRepository");
        const lockedRead = settingsRepo.getSettingsByUserIdForUpdate.bind(settingsRepo);
        let reached!: () => void;
        let proceed!: () => void;
        const holding = new Promise<void>((r) => { reached = r; });
        const gate = new Promise<void>((r) => { proceed = r; });
        // The forced refresh holds the settings row, before it rewrites the day.
        const spy = vi.spyOn(settingsRepo, "getSettingsByUserIdForUpdate").mockImplementationOnce(async (id) => {
            const row = await lockedRead(id);
            reached();
            await gate;
            return row;
        });
        const refresh = service.getDayRecord(user.id, DateTime.fromISO("2023-11-14", { zone: "utc" }), true);
        let invalidating: Promise<void> | undefined;
        try {
            await holding;
            invalidating = resolve("dayCacheService").mutate(user.id, async () => undefined, async () => [
                { start: seconds("2023-11-14T12:00Z"), end: seconds("2023-11-14T13:00Z") },
            ]);
            await waitForBlockedStatement("pg_advisory_xact_lock");
        } finally {
            proceed();
            await Promise.allSettled([refresh, invalidating]);
            spy.mockRestore();
        }

        await refresh;
        await invalidating;
        // The invalidation ran last, so the day is rebuilt on its next read.
        expect(await countRows(sql`SELECT COUNT(*) AS count FROM day_records WHERE user_id = ${user.id}`)).toBe(0);
    });

    it.each(["name", "settings"])("preserves a legacy baseline on the first %s zone change", async (path) => {
        const user = await createUser({ timezone: "America/Chicago" });
        const before = (await resolve("timezoneService").getTimeline(user.id)).bounds("2023-11-14");
        if (path === "name") await resolve("settingsService").updateTimezoneByName(user.id, user.username, "America/Los_Angeles");
        else await resolve("settingsService").updateUserSettings({ id: user.id, username: user.username, email: user.email, emailVerified: true }, {
            username: user.username, email: user.email, timeZoneId: await timezoneIdFor("America/Los_Angeles"), entryFillType: "end_time", percentageCalculationType: "weight_per_goal",
        }, { VerifiedPasswordHash: null, BrowserSignedInAt: null });
        expect((await resolve("timezoneService").getTimeline(user.id)).bounds("2023-11-14")).toEqual(before);
        expect(await resolve("timezoneRepository").getTimezoneHistory(user.id)).toHaveLength(2);
    });

    it.each([
        ["America/New_York", "America/Los_Angeles", "2023-11-15T02:00Z", "2023-11-15T07:30Z", "2023-11-15T08:00Z"],
        ["Asia/Tokyo", "Asia/Shanghai", "2023-11-14T14:30Z", "2023-11-14T15:30Z", "2023-11-14T16:00Z"],
    ])("assigns entries and cached goal flags consistently across %s -> %s", async (before, after, at, lateEntryEnd, closing) => {
        const user = await createUser({ timezone: after });
        await getDb().insert(userTimezoneHistory).values([
            { user_id: user.id, timezone_id: await timezoneIdFor(before), changed_at: 0, changed_by: "signup" },
            { user_id: user.id, timezone_id: await timezoneIdFor(after), changed_at: seconds(at), changed_by: "travel" },
        ]);
        const bucketId = await createBucket(user.id);
        await createGoal(user.id, { bucketIds: [bucketId], periodStart: seconds(lateEntryEnd) - 1800 });
        await createEntry(user.id, { bucketId, startTime: seconds(lateEntryEnd) - 600, endTime: seconds(lateEntryEnd) });
        // Ends exactly at the shared boundary: attributed to the day that closes.
        await createEntry(user.id, { bucketId, startTime: seconds(closing) - 300, endTime: seconds(closing) });
        await createEntry(user.id, { bucketId, startTime: seconds(closing), endTime: seconds(closing) + 60 });
        const service = resolve("dayRecordService");
        const records = await service.getDayRecordsForRange(user.id, "2023-11-14", "2023-11-15");
        expect(records.map((r) => r.goalStatuses[0]!.duration)).toEqual([900, 60]);
        expect(records[0]!.goalStatuses[0]!.goalAddedUpdated).toBe(true);
        const cached = await service.getDayRecordsForRange(user.id, "2023-11-14", "2023-11-15");
        expect(cached[0]!.goalStatuses[0]!.goalAddedUpdated).toBe(true);
        const totals = await resolve("reportService").getBucketTotals(user.id, "2023-11-14", "2023-11-14");
        expect(totals[0]!.TotalDuration).toBe(900);
        const heatmap = await resolve("reportService").getHourlyHeatmap(user.id, "2023-11-14", "2023-11-14");
        expect(heatmap.Combined[23]).toBe(bucketId);
        expect(heatmap.Combined[0]).toBeNull();
    });

    it("finds the first reportable day via boundaries when a westward move repeats a date", async () => {
        const user = await createUser({ timezone: "America/Los_Angeles" });
        await getDb().insert(userTimezoneHistory).values([
            { user_id: user.id, timezone_id: await timezoneIdFor("Asia/Tokyo"), changed_at: 0, changed_by: "signup" },
            { user_id: user.id, timezone_id: user.timezoneId, changed_at: seconds("2023-11-14T20:00Z"), changed_by: "travel" },
        ]);
        const bucketId = await createBucket(user.id);
        await createGoal(user.id, { bucketIds: [bucketId] });
        await createEntry(user.id, { bucketId, startTime: seconds("2023-11-15T01:00Z") - 600, endTime: seconds("2023-11-15T01:00Z") });
        const records = await resolve("dayRecordService").getDayRecordsForRange(user.id, "2023-11-14", "2023-11-15");
        expect(records[0]!.totalPercentage).toBeNull();
        expect(records[1]!.goalStatuses[0]!.duration).toBe(600);
    });

    it("cache reset migration deletes both caches while retaining source data", async () => {
        const user = await createUser();
        const bucketId = await createBucket(user.id);
        await createGoal(user.id, { bucketIds: [bucketId] });
        await createEntry(user.id, { bucketId, startTime: seconds("2023-11-14T12:00Z"), endTime: seconds("2023-11-14T13:00Z") });
        const migration = await readFile("drizzle/0023_reset_timezone_day_records.sql", "utf8");
        // A transaction isolates a whole-cache delete from other tests, rolling
        // back even on success; the real migration chain is checked at setup.
        await expect(resolve("transactionManager").run(async () => {
            await resolve("dayRecordService").getDayRecordsForRange(user.id, "2023-11-14", "2023-11-14");
            for (const statement of migration.split("--> statement-breakpoint")) await getDb().execute(sql.raw(statement));
            expect(await resolve("timezoneRepository").getTimezoneHistory(user.id)).toEqual([{ changed_at: 0, zone: user.timezoneName }]);
            // A second application cannot duplicate a signup or migrated baseline.
            for (const statement of migration.split("--> statement-breakpoint")) await getDb().execute(sql.raw(statement));
            expect(await resolve("timezoneRepository").getTimezoneHistory(user.id)).toHaveLength(1);
            expect(await query(sql`SELECT id FROM day_records WHERE user_id = ${user.id}`)).toEqual([]);
            const rebuilt = await resolve("dayRecordService").getDayRecordsForRange(user.id, "2023-11-14", "2023-11-14");
            expect(rebuilt[0]!.goalStatuses[0]!.duration).toBe(3600);
            throw new Error("rollback migration exercise");
        })).rejects.toThrow("rollback migration exercise");
        expect(await getDb().select().from(settings).where(eq(settings.user_id, user.id))).toHaveLength(1);
    });
});
