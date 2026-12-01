import { DateTime } from "luxon";
import { expect, it, vi } from "vitest";
import { resolve } from "../helpers/container";
import { createBucket, createEntry, createUser } from "../helpers/factories";

it("counts one entry once when a saved goal contains a repeated bucket selection", async () => {
	const user = await createUser({ timezone: "Africa/Abidjan" });
	const bucket = await createBucket(user.id);
	const date = DateTime.fromISO("2026-06-08", { zone: user.timezoneName });
	const clock = vi.spyOn(Date, "now").mockReturnValue(date.toMillis());
	try {
		expect((await resolve("goalService").createGoal(user.id, {
			name: "Work", code: "WRK", color: "#3366cc", weight: 1, favorite: false,
			buckets: [bucket, bucket],
			goalRanges: [{ TimeType: "all_days", Minimum: 3600, Maximum: null }],
		})).success).toBe(true);
	} finally {
		clock.mockRestore();
	}

	const end = date.plus({ hours: 12 }).toSeconds();
	await createEntry(user.id, { bucketId: bucket, startTime: end - 1800, endTime: end });

	const service = resolve("dayRecordService");
	await service.getDayRecord(user.id, date);
	const cached = await service.getDayRecord(user.id, date);
	expect(cached).toMatchObject({ totalPercentage: 50, goalStatuses: [{ duration: 1800 }] });
});
