import { describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import { resolve } from "../helpers/container";
import { countRows } from "../helpers/database";
import { createBucket, createEntry, createUser } from "../helpers/factories";

async function primeDayCache(userId: number) {
	const bucketId = await createBucket(userId);
	const startTime = Date.parse("2024-06-10T14:00Z") / 1000;
	await createEntry(userId, { bucketId, startTime, endTime: startTime + 3600 });
	await resolve("dayRecordService").getDayRecordsForRange(userId, "2024-06-10", "2024-06-10");
}

describe("settings regressions", () => {
	describe("DAT-7: SettingsService.updateUserSettings missing validation", () => {
		it("refuses an omitted timeZoneId cleanly instead of crashing PostgreSQL on NOT NULL", async () => {
			const user = await createUser({ emailVerified: true });

			const result = await resolve("settingsService").updateUserSettings(
				{ id: user.id, username: user.username, email: user.email, emailVerified: true },
				{
					username: user.username,
					email: user.email,
					entryFillType: "end_time",
					percentageCalculationType: "weight_per_goal",
				},
				{ VerifiedPasswordHash: null, BrowserSignedInAt: null },
			);

			expect(result.Success).toBe(false);
		});

		it("refuses an unknown timeZoneId cleanly instead of throwing a raw FK error", async () => {
			const user = await createUser({ emailVerified: true });

			const result = await resolve("settingsService").updateUserSettings(
				{ id: user.id, username: user.username, email: user.email, emailVerified: true },
				{
					username: user.username,
					email: user.email,
					timeZoneId: 999_999,
					entryFillType: "end_time",
					percentageCalculationType: "weight_per_goal",
				},
				{ VerifiedPasswordHash: null, BrowserSignedInAt: null },
			);

			expect(result.Success).toBe(false);
		});

		it("does not record a spurious timezone history entry when timeZoneId arrives as a numeric string matching the stored id", async () => {
			const user = await createUser({ emailVerified: true });
			const before = await countRows(sql`SELECT COUNT(*) AS count FROM user_timezone_history WHERE user_id = ${user.id}`);

			const result = await resolve("settingsService").updateUserSettings(
				{ id: user.id, username: user.username, email: user.email, emailVerified: true },
				{
					username: user.username,
					email: user.email,
					timeZoneId: String(user.timezoneId),
					entryFillType: "end_time",
					percentageCalculationType: "weight_per_goal",
				},
				{ VerifiedPasswordHash: null, BrowserSignedInAt: null },
			);

			expect(result.Success).toBe(true);
			const after = await countRows(sql`SELECT COUNT(*) AS count FROM user_timezone_history WHERE user_id = ${user.id}`);
			expect(after).toBe(before);
		});
	});

	describe("DAT-9: refused settings/timezone saves wipe the account's day_records cache", () => {
		it("preserves cached day_records when updateTimezoneByName refuses an unknown timezone", async () => {
			const user = await createUser();
			await primeDayCache(user.id);
			expect(await countRows(sql`SELECT COUNT(*) AS count FROM day_records WHERE user_id = ${user.id}`)).toBe(1);

			const result = await resolve("settingsService").updateTimezoneByName(user.id, user.username, "Not/A_Zone");

			expect(result.Success).toBe(false);
			expect(await countRows(sql`SELECT COUNT(*) AS count FROM day_records WHERE user_id = ${user.id}`)).toBe(1);
		});

		it("preserves cached day_records when updateUserSettings refuses a wrong current password", async () => {
			const user = await createUser({ emailVerified: true, password: "real-password-hash" });
			await primeDayCache(user.id);
			expect(await countRows(sql`SELECT COUNT(*) AS count FROM day_records WHERE user_id = ${user.id}`)).toBe(1);

			const result = await resolve("settingsService").updateUserSettings(
				{ id: user.id, username: user.username, email: user.email, emailVerified: true },
				{ username: user.username, email: `other_${user.email}`, timeZoneId: user.timezoneId, entryFillType: "end_time", percentageCalculationType: "weight_per_goal" },
				{ VerifiedPasswordHash: null, BrowserSignedInAt: null },
			);

			expect(result.Success).toBe(false);
			expect(await countRows(sql`SELECT COUNT(*) AS count FROM day_records WHERE user_id = ${user.id}`)).toBe(1);
		});
	});

	it("#356: a new account's clock is automatic, and a saved one is read back and exported", async () => {
		const user = await createUser();
		const service = resolve("settingsService");
		expect((await service.getUserSettings(user.id))?.ClockFormat).toBe("automatic");

		const result = await service.updateUserSettings(
			{ id: user.id, username: user.username, email: user.email, emailVerified: false },
			{ partial: true, clockFormat: "24_hour" },
			{ VerifiedPasswordHash: null, BrowserSignedInAt: null },
		);

		expect(result.Success).toBe(true);
		expect((await service.getUserSettings(user.id))?.ClockFormat).toBe("24_hour");
		expect((await resolve("dataExportService").getExport(user.id)).Settings?.ClockFormat).toBe("24_hour");
	});

	it("SQL-5: saving a timezone for an account missing its settings persists the accepted value", async () => {
		const user = await createUser();
		await resolve("settingsRepository").deleteSettingsByUserId(user.id);
		const settings = resolve("settingsService");

		const result = await settings.updateTimezoneByName(user.id, user.username, "Asia/Tokyo");
		expect(result.Success).toBe(true);
		expect(await settings.getUserTimezone(user.id)).toMatchObject({ TimezoneName: "Asia/Tokyo" });
		expect(await resolve("timezoneRepository").getTimezoneHistory(user.id)).toMatchObject([
			{ changed_at: 0, zone: "America/New_York" },
			{ zone: "Asia/Tokyo" },
		]);
	});
});
