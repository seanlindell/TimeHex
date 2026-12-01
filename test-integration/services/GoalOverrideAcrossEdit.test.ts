import { describe, it, expect } from "vitest";
import { DateTime } from "luxon";
import { sql } from "drizzle-orm";
import { query } from "../helpers/database";
import { resolve } from "../helpers/container";
import { createBucket, createUser } from "../helpers/factories";
import singleDayTimeStamps from "~~/app/utils/singleDayTimeStamps";

/**
 * Bug hunt 2026-11-30 (TST-2): a one-off goal override is stored against the
 * goal *version* it was made for (`time_goal_overrides.time_goal_id`), and
 * editing a goal versions it — `GoalService.updateGoal` closes the old row's
 * period and creates a new goal row. Nothing carries the overrides over, so
 * an override planned for an upcoming day ("vacation on Friday: no minimum")
 * silently stops applying the moment the goal is edited for any reason, even
 * a colour change, and Friday is scored against the full minimum.
 *
 * Expected: an override for a day on or after the edit still applies to the
 * goal on that day. Fails on the base commit.
 */

const ZONE = "America/New_York";
const HOUR = 3600;

describe("goal overrides survive a goal edit (TST-2)", () => {
	const goalService = resolve("goalService");
	const goalOverrideService = resolve("goalOverrideService");
	const percentageService = resolve("percentageService");

	it("an override for tomorrow still applies after the goal's colour is changed today", async () => {
		const user = await createUser({ timezone: ZONE });
		const bucketId = await createBucket(user.id);
		const input = {
			name: "Deep work",
			code: "DWK",
			color: "#336699",
			weight: 1,
			favorite: false,
			buckets: [bucketId],
			goalRanges: [{ Minimum: 4 * HOUR, Maximum: null, TimeType: "all_days" }],
		};
		expect(await goalService.createGoal(user.id, input)).toEqual({ success: true, error: null });
		const [original] = await goalService.getActiveGoals(user.id);

		const tomorrow = DateTime.now().setZone(ZONE).plus({ days: 1 }).startOf("day");
		const created = await goalOverrideService.createOverride(user.id, {
			timeGoalId: original!.Id,
			date: tomorrow.toISODate()!,
			minimum: 0,
			maximum: null,
			reason: "Vacation",
		});
		expect(created.success).toBe(true);

		expect((await goalService.updateGoal(user.id, original!.Id, { ...input, color: "#993366" })).success).toBe(true);

		const { dayStart, nextDayStart } = singleDayTimeStamps(tomorrow, ZONE);
		const { goalStatuses } = await percentageService.calculateDayPercentageFromRange(user.id, tomorrow, dayStart, nextDayStart, false);

		expect(goalStatuses).toHaveLength(1);
		expect(goalStatuses[0]!.min).toBe(0);
		expect(goalStatuses[0]!.overrideReason).toBe("Vacation");

		// The explorer's version asserted that the row stayed on the superseded
		// version, which is how the bug happened. The edit now carries it over:
		// tomorrow is scored by the new version, so the override lives there.
		const [current] = await goalService.getActiveGoals(user.id);
		const rows = await query<{ time_goal_id: number }>(
			sql`SELECT time_goal_id FROM time_goal_overrides WHERE date = ${tomorrow.toISODate()!} AND reason = 'Vacation'`,
		);
		expect(rows).toEqual([{ time_goal_id: current!.Id }]);
	});
});
