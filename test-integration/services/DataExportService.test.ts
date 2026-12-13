import { describe, it, expect, beforeEach } from "vitest";
import { eq, sql } from "drizzle-orm";
import { getDb } from "~~/shared/db";
import { entryTags, settings, userTimezoneHistory } from "~~/shared/db/schema";
import { expectDatabaseError, openSeparateConnection, query } from "../helpers/database";
import { resolve } from "../helpers/container";
import {
	createBucket,
	createDashboardWidget,
	createEntry,
	createFlow,
	createGoal,
	createGoalOverride,
	createTag,
	createUser,
	timezoneIdFor,
	type TestUser,
} from "../helpers/factories";

/**
 * The data export (#138) against real tables: that every whole-account read is
 * scoped to its owner — including the rows reached only through a parent, like
 * entry tags and goal children — and that the snapshot it reads from really is
 * one snapshot, which mocks cannot show.
 */
describe("DataExportService", () => {
	const dataExportService = resolve("dataExportService");
	const transactionManager = resolve("transactionManager");
	const exportRepository = resolve("exportRepository");

	let user: TestUser;
	let stranger: TestUser;

	beforeEach(async () => {
		user = await createUser({ timezone: "Europe/London" });
		stranger = await createUser();
	});

	/** An account with one of everything, so a leak in any table shows. */
	async function populate(owner: TestUser): Promise<{ bucketId: number; deletedBucketId: number; tagId: number; goalId: number }> {
		const bucketId = await createBucket(owner.id, { code: "WRK" });
		const deletedBucketId = await createBucket(owner.id, { code: "OLD", deleted: true });
		const tagId = await createTag(owner.id, { code: "FOC" });
		const later = await createEntry(owner.id, { bucketId, startTime: 1_700_100_000, endTime: 1_700_103_600, description: "later" });
		await createEntry(owner.id, { bucketId: deletedBucketId, startTime: 1_700_000_000, endTime: 1_700_000_600 });
		await getDb().insert(entryTags).values({ entry_id: later, tag_id: tagId });
		const goalId = await createGoal(owner.id, {
			bucketIds: [bucketId, deletedBucketId],
			ranges: [
				{ minimum: 3600, maximum: null, timeType: "weekdays" },
				{ minimum: null, maximum: 1800, timeType: "weekends" },
			],
			weight: "2.5",
			periodStart: 1_690_000_000,
			periodEnd: 1_695_000_000,
		});
		await createGoalOverride(goalId, { date: "2023-11-15", minimum: 0, reason: "Holiday" });
		await getDb().insert(userTimezoneHistory).values({
			user_id: owner.id,
			timezone_id: await timezoneIdFor(owner.timezoneName),
			changed_at: 1_680_000_000,
			changed_by: owner.username,
		});
		// A running timer is not part of the export; it must not break it either.
		await createFlow(owner.id, { bucketId, startTime: 1_700_200_000 });

		return { bucketId, deletedBucketId, tagId, goalId };
	}

	it("exports the account's whole history and nothing of anyone else's", async () => {
		const mine = await populate(user);
		await populate(stranger);

		const view = await dataExportService.getExport(user.id);

		expect(view.Settings).toMatchObject({
			Timezone: "Europe/London",
			TimezoneHistory: [{ Timezone: "Europe/London", ChangedAt: 1_680_000_000, ChangedBy: user.username }],
		});
		expect(view.Buckets.map((bucket) => [bucket.Id, bucket.Deleted])).toEqual([
			[mine.bucketId, false],
			[mine.deletedBucketId, true],
		]);
		expect(view.Tags.map((tag) => tag.Id)).toEqual([mine.tagId]);
		// Oldest first, whichever was inserted first.
		expect(view.Entries.map((entry) => [entry.BucketId, entry.StartTime, entry.TagIds])).toEqual([
			[mine.deletedBucketId, 1_700_000_000, []],
			[mine.bucketId, 1_700_100_000, [mine.tagId]],
		]);
		expect(view.Goals).toEqual([
			expect.objectContaining({
				Id: mine.goalId,
				Weight: "2.5",
				BucketIds: [mine.bucketId, mine.deletedBucketId].sort((a, b) => a - b),
				Ranges: [
					{ TimeType: "weekdays", Minimum: 3600, Maximum: null },
					{ TimeType: "weekends", Minimum: null, Maximum: 1800 },
				],
				Periods: [{ StartTime: 1_690_000_000, EndTime: 1_695_000_000 }],
				Overrides: [expect.objectContaining({ Date: "2023-11-15", Minimum: 0, Maximum: null, Reason: "Holiday" })],
			}),
		]);
	});

	it("scopes rows reached through a parent by the parent's owner", async () => {
		const theirs = await populate(stranger);

		// Each of these tables is reached through an entry or a goal; none of
		// the stranger's rows may surface under this account.
		expect(await exportRepository.getEntryTags(user.id)).toEqual([]);
		expect(await exportRepository.getGoalBuckets(user.id)).toEqual([]);
		expect(await exportRepository.getGoalRanges(user.id)).toEqual([]);
		expect(await exportRepository.getGoalPeriods(user.id)).toEqual([]);
		expect(await exportRepository.getGoalOverrides(user.id)).toEqual([]);
		expect((await exportRepository.getGoalBuckets(stranger.id)).map((link) => link.time_goal_id)).toEqual([theirs.goalId, theirs.goalId]);
	});

	// #289 (DAT-14).
	it("exports the dashboard layout in order, and nobody else's", async () => {
		const second = await createDashboardWidget(user.id, 1);
		const first = await createDashboardWidget(user.id, 0);
		await createDashboardWidget(stranger.id, 0);

		const view = await dataExportService.getExport(user.id);

		expect(view.DashboardWidgets.map((widget) => [widget.Id, widget.Position])).toEqual([[first, 0], [second, 1]]);
	});

	// #289 (DAT-14): the history used to be nested in Settings only.
	it("exports the time zone history of an account with no settings row", async () => {
		await populate(user);
		await getDb().delete(settings).where(eq(settings.user_id, user.id));

		const view = await dataExportService.getExport(user.id);

		expect(view.Settings).toBeNull();
		expect(view.TimezoneHistory).toEqual([{ Timezone: "Europe/London", ChangedAt: 1_680_000_000, ChangedBy: user.username }]);
	});

	it("exports an account with nothing in it", async () => {
		const view = await dataExportService.getExport(user.id);

		expect(view).toMatchObject({ Buckets: [], Tags: [], Entries: [], Goals: [] });
		expect(view.Settings?.TimezoneHistory).toEqual([]);
	});

	it("builds both files from a real account", async () => {
		await populate(user);

		const json = await dataExportService.getJsonFile(user.id);
		const csv = await dataExportService.getCsvArchive(user.id);

		expect(JSON.parse(json.Body as string).Entries).toHaveLength(2);
		expect(csv.Body).toBeInstanceOf(Uint8Array);
		// "PK\x03\x04", the signature every ZIP starts with.
		expect(Array.from((csv.Body as Uint8Array).slice(0, 4))).toEqual([0x50, 0x4b, 0x03, 0x04]);
	});

	describe("runReadOnlySnapshot", () => {
		it("sees one snapshot even while another connection writes", async () => {
			const bucketId = await createBucket(user.id);
			await createEntry(user.id, { bucketId, startTime: 1_700_000_000, endTime: 1_700_000_600 });

			const other = await openSeparateConnection();
			try {
				const counts = await transactionManager.runReadOnlySnapshot(async () => {
					const before = (await exportRepository.getEntries(user.id)).length;
					await other.query(
						"INSERT INTO time_entries (user_id, time_bucket_id, start_time, end_time) VALUES ($1, $2, 1700001000, 1700001600)",
						[user.id, bucketId],
					);
					const after = (await exportRepository.getEntries(user.id)).length;
					return { before, after };
				});

				expect(counts).toEqual({ before: 1, after: 1 });
				expect(await exportRepository.getEntries(user.id)).toHaveLength(2);
			} finally {
				await other.end();
			}
		});

		it("refuses a write", async () => {
			const error = await expectDatabaseError(() =>
				transactionManager.runReadOnlySnapshot(async () => {
					await createBucket(user.id);
				}),
			);

			// read_only_sql_transaction
			expect(error.code).toBe("25006");
			expect(await query(sql`SELECT id FROM time_buckets WHERE user_id = ${user.id}`)).toEqual([]);
		});
	});
});
