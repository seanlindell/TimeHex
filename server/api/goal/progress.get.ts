import authorizeRequest from "~/utils/authorizeRequest";
import formatDuration from "~/utils/formatDuration";
import { db } from "~/db/index";
import {
	timeEntries,
	timeGoals,
	settings,
	timeZones,
	timeFlows,
} from "~/db/schema";
import { gt, lt, eq, and } from "drizzle-orm";
import { DateTime } from "luxon";

export default defineEventHandler(async (event) => {
	const user = await authorizeRequest(event);

	const userTimeZone = (
		await db
			.select({
				timezone: timeZones.name,
			})
			.from(settings)
			.leftJoin(timeZones, eq(settings.timezone_id, timeZones.id))
			.where(eq(settings.user_id, user.id))
	)[0].timezone;

	const dt = DateTime.now().setZone(userTimeZone ?? "America/New_York");
	const dtStart = dt.startOf("day").toSeconds();

	let userTimeEntries = await db
		.select()
		.from(timeEntries)
		.where(
			and(
				eq(timeEntries.user_id, user.id),
				gt(timeEntries.end_time, dtStart),
			),
		);

	const timeFlow = await db
		.select()
		.from(timeFlows)
		.where(eq(timeFlows.user_id, user.id));

	userTimeEntries.push({
		id: 0,
		start_time: timeFlow[0].start_time,
		end_time: DateTime.now().toSeconds(),
		time_bucket_id: timeFlow[0].time_bucket_id,
		description: timeFlow[0].description,
		user_id: user.id,
	});

	const dayOfWeek = dt.weekday;
	const isWeekend = dayOfWeek === 6 || dayOfWeek === 7;

	const timeGoalData = await db.query.timeGoals.findMany({
		where: eq(timeGoals.user_id, user.id),
		with: {
			timeGoalRanges: true,
			timeGoalBuckets: {
				with: {
					timeBucket: true,
				},
			},
			
		},
	});

	let goalStatuses = [];

	for (const timeGoal of timeGoalData) {

		let sum = 0;

		for (const timeGoalBuckets of timeGoal.timeGoalBuckets) {
		
			for (const timeEntry of userTimeEntries) {
				
				if (timeEntry.time_bucket_id === timeGoalBuckets.timeBucket.id) {
					sum += timeEntry.end_time - timeEntry.start_time;
				}
				

			}
		
		}

		let timeGoalMinRange : number | null = null;
		let timeGoalMaxRange : number | null = null;

		switch (timeGoal.timeGoalRanges[0]?.time_type) {
			case "all_days":
				timeGoalMinRange = timeGoal.timeGoalRanges[0].minimum;
				timeGoalMaxRange = timeGoal.timeGoalRanges[0].maximum;
				break;
			case "weekdays":
			case "weekends":
				timeGoalMinRange = timeGoal.timeGoalRanges[isWeekend ? 1 : 0].minimum;
				timeGoalMaxRange = timeGoal.timeGoalRanges[isWeekend ? 1 : 0].maximum;
				break;
			case "monday":
			case "tuesday":
			case "wednesday":
			case "thursday":
			case "friday":
			case "saturday":
			case "sunday":
				timeGoalMinRange = timeGoal.timeGoalRanges[dayOfWeek - 1].minimum;
				timeGoalMaxRange = timeGoal.timeGoalRanges[dayOfWeek - 1].maximum;
				break;
		}

		let goalStatus = "incomplete";
		if ((timeGoalMaxRange == null || sum <= timeGoalMaxRange) && (timeGoalMinRange == null || sum >= timeGoalMinRange)) {
			goalStatus = "complete";
		}
		else if (timeGoalMaxRange != null && sum > timeGoalMaxRange) {
			goalStatus = "over";
		}


		goalStatuses.push({
			name: timeGoal.name,
			code: timeGoal.code,
			color: timeGoal.color,
			min: timeGoalMinRange,
			max: timeGoalMaxRange,
			status: goalStatus,
			duration: sum,
			formattedDuration: formatDuration(sum),
		});

	}

	return goalStatuses;
});
