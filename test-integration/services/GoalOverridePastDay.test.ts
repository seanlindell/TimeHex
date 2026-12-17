import { describe, it, expect, vi } from "vitest";
import { DateTime } from "luxon";
import { resolve } from "../helpers/container";
import { createBucket, createEntry, createGoal, createUser } from "../helpers/factories";

/**
 * Hackathon 2026-11-30, COR2-4 (correctness explorer, second opinion): an
 * override for a past day, made after the goal was edited, used to attach to
 * the current version and do nothing while the save reported success.
 *
 * The rule now (review pass 2): an override is accepted only on the version
 * that scored its date, which is the one the day's record lists. Any other
 * version is refused with a reason; nothing guesses which versions belong to
 * one goal.
 */

const ZONE = "America/New_York";
/** 17:13 on 2023-11-14 in New York, long past. */
const ENTRY_END = 1_700_000_000;
const ENTRY_DATE = "2023-11-14";

describe("COR2-4: an override for a past day after the goal was edited", () => {
	const goalService = resolve("goalService");
	const goalOverrideService = resolve("goalOverrideService");
	const dayRecordService = resolve("dayRecordService");
	const day = () => DateTime.fromISO(ENTRY_DATE, { zone: ZONE });

	it("applies when made for the version the day's record lists, even after the code changed; any other version is refused", async () => {
		const user = await createUser({ timezone: ZONE });
		const bucketId = await createBucket(user.id);
		// Active since before the day: a one-hour minimum, 30 minutes logged.
		const firstVersion = await createGoal(user.id, { bucketIds: [bucketId], code: "BOOK", ranges: [{ minimum: 3600, maximum: null }] });
		await createEntry(user.id, { bucketId, startTime: ENTRY_END - 1800, endTime: ENTRY_END });

		// A later edit that also changes the code (review pass 2, finding 3).
		const edited = await goalService.updateGoal(user.id, firstVersion, {
			name: "Reading",
			code: "READ",
			color: "#4f46e5",
			weight: 1,
			favorite: false,
			buckets: [bucketId],
			goalRanges: [{ Minimum: 3600, Maximum: null, TimeType: "all_days" }],
		});
		expect(edited.success).toBe(true);
		const [currentVersion] = await goalService.getActiveGoals(user.id);

		const ill = { date: ENTRY_DATE, minimum: 0, maximum: null, reason: "Ill" };

		// The current version did not score that day: refused, not "saved".
		const refused = await goalOverrideService.createOverride(user.id, { ...ill, timeGoalId: currentVersion!.Id });
		expect(refused.success).toBe(false);
		expect(refused.error).toContain("did not score that day");

		// The version the day's record lists is what the day summary's override
		// form offers for that date.
		const before = await dayRecordService.getDayRecord(user.id, day());
		const scoringVersion = before.goalStatuses[0]!.goalId!;
		expect(scoringVersion).toBe(firstVersion);
		expect(await goalOverrideService.createOverride(user.id, { ...ill, timeGoalId: scoringVersion })).toEqual({ success: true, error: null });

		const record = await dayRecordService.getDayRecord(user.id, day());
		expect(record.goalStatuses).toHaveLength(1);
		expect(record.goalStatuses[0]!.overrideReason).toBe("Ill");
		expect(record.goalStatuses[0]!.min).toBe(0);
		expect(record.totalPercentage).toBe(100);
	});

	it("never moves an override onto a deleted goal that a new goal with the same code replaced (review pass 2, finding 1)", async () => {
		const user = await createUser({ timezone: ZONE });
		const bucketId = await createBucket(user.id);
		const deleted = await createGoal(user.id, { bucketIds: [bucketId], code: "READ" });
		await createEntry(user.id, { bucketId, startTime: ENTRY_END - 1800, endTime: ENTRY_END });

		// Goal A deleted and an unrelated goal B, reusing its code, created in the same second.
		const clock = vi.spyOn(Date, "now").mockReturnValue(Date.now());
		try {
			expect(await goalService.deleteGoal(deleted, user.id)).toEqual({ success: true, error: null });
			expect((await goalService.createGoal(user.id, {
				name: "Reading again", code: "READ", color: "#4f46e5", weight: 1, favorite: false,
				buckets: [bucketId], goalRanges: [{ Minimum: 600, Maximum: null, TimeType: "all_days" }],
			})).success).toBe(true);
		} finally {
			clock.mockRestore();
		}
		const [created] = await goalService.getActiveGoals(user.id);

		const result = await goalOverrideService.createOverride(user.id, {
			timeGoalId: created!.Id, date: ENTRY_DATE, minimum: 0, maximum: null, reason: "Ill",
		});

		expect(result.success).toBe(false);
		const record = await dayRecordService.getDayRecord(user.id, day());
		expect(record.goalStatuses).toMatchObject([{ goalId: deleted, overrideReason: null }]);
	});

	it("lists the version that scored a past day the account has no record for yet, and accepts it (review pass 3)", async () => {
		// Created on Monday, edited on Tuesday, first entry on Wednesday: Monday
		// gets no day record (it is before the first entry), but Monday's
		// version is still the one an override for Monday must be made on.
		const user = await createUser({ timezone: ZONE });
		const bucketId = await createBucket(user.id);
		const at = (iso: string) => DateTime.fromISO(iso, { zone: ZONE }).toSeconds();
		const monday = await createGoal(user.id, { bucketIds: [bucketId], code: "BOOK", periodStart: at("2023-11-13T09:00"), periodEnd: at("2023-11-14T12:00") });
		const tuesday = await createGoal(user.id, { bucketIds: [bucketId], code: "READ", periodStart: at("2023-11-14T12:00") });
		await createEntry(user.id, { bucketId, startTime: at("2023-11-15T10:00"), endTime: at("2023-11-15T11:00") });

		expect((await goalOverrideService.getGoalsScoringDate(user.id, "2023-11-13")).map((goal) => goal.Id)).toEqual([monday]);
		expect((await goalOverrideService.getGoalsScoringDate(user.id, "2023-11-14")).map((goal) => goal.Id)).toEqual([tuesday]);
		expect((await goalOverrideService.getGoalsScoringDate(user.id, "2023-11-12")).map((goal) => goal.Id)).toEqual([]);

		expect(await goalOverrideService.createOverride(user.id, {
			timeGoalId: monday, date: "2023-11-13", minimum: 0, maximum: null, reason: "Ill",
		})).toEqual({ success: true, error: null });
	});
});

