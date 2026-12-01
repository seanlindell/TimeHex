import { describe, it, expect } from "vitest";
import { DateTime } from "luxon";
import { resolve } from "../helpers/container";
import { createBucket, createEntry, createGoal, createUser } from "../helpers/factories";

/**
 * Hackathon 2026-11-30, correctness explorer (second opinion). Fails on the
 * base commit; see the write-up (COR2-4).
 */

const ZONE = "America/New_York";
/** 17:13 on 2023-11-14 in New York, long past. */
const ENTRY_END = 1_700_000_000;
const ENTRY_DATE = "2023-11-14";

describe("COR2-4: an override for a past day applies after the goal was edited", () => {
	const goalService = resolve("goalService");
	const goalOverrideService = resolve("goalOverrideService");
	const dayRecordService = resolve("dayRecordService");

	it("excuses the day it names, whichever goal version the override form offered", async () => {
		const user = await createUser({ timezone: ZONE });
		const bucketId = await createBucket(user.id);
		// Active since before the day: a one-hour minimum, 30 minutes logged.
		const firstVersion = await createGoal(user.id, { bucketIds: [bucketId], ranges: [{ minimum: 3600, maximum: null }] });
		await createEntry(user.id, { bucketId, startTime: ENTRY_END - 1800, endTime: ENTRY_END });

		// Any later edit (a colour change) versions the goal.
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

		// The override page offers only `GET /api/goal/all`, the current version.
		const [currentVersion] = await goalService.getActiveGoals(user.id);
		expect(currentVersion!.Id).not.toBe(firstVersion);

		// "I was ill that day": no minimum on 2023-11-14.
		const created = await goalOverrideService.createOverride(user.id, {
			timeGoalId: currentVersion!.Id,
			date: ENTRY_DATE,
			minimum: 0,
			maximum: null,
			reason: "Ill",
		});
		expect(created.success).toBe(true);

		const record = await dayRecordService.getDayRecord(user.id, DateTime.fromISO(ENTRY_DATE, { zone: ZONE }));

		// The day is scored by the version active then, which has no override.
		expect(record.goalStatuses).toHaveLength(1);
		expect(record.goalStatuses[0]!.overrideReason).toBe("Ill");
		expect(record.goalStatuses[0]!.min).toBe(0);
		expect(record.totalPercentage).toBe(100);
	});
});
