import authorizeRequest from "~/utils/authorizeRequest";
import nestChildrenInParent from "~/utils/nestChildrenInParent";
import formatDuration from "~/utils/formatDuration";
import { db } from "~/db/index";
import {
	timeEntries,
	timeGoals,
	timeGoalBuckets,
	timeGoalRanges,
	timeBuckets,
	settings,
	timeZones,
} from "~/db/schema";
import { gt, lt, eq, and, max } from "drizzle-orm";
import { DateTime } from "luxon";
import { time } from "drizzle-orm/mysql-core";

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

	const rawUserTimeGoals = await db
		.select()
		.from(timeGoals)
		.leftJoin(
			timeGoalBuckets,
			eq(timeGoals.id, timeGoalBuckets.time_goal_id),
		)
		.leftJoin(
			timeBuckets,
			eq(timeGoalBuckets.time_bucket_id, timeBuckets.id),
		)
		.leftJoin(
			timeGoalRanges,
			eq(timeGoals.id, timeGoalRanges.time_goal_id),
		)
		.where(eq(timeGoals.user_id, user.id));

	const userTimeGoals = nestChildrenInParent<typeof timeGoals.$inferSelect, typeof timeBuckets.$inferSelect>({
		data: rawUserTimeGoals,
		parentAccessor: (row) => row.time_goals,
		childAccessor: (row) => row.time_buckets,
		parentKeyField: "id",
		childKeyField: "id",
		linkAccessor: (row) => row.time_goal_buckets,
	});

	const dt = DateTime.now().setZone(userTimeZone ?? "America/New_York");
	const dtStart = dt.startOf("day").toSeconds();
	const dtEnd = dt.endOf("day").toSeconds();

	const userTimeEntries = await db
		.select()
		.from(timeEntries)
		.where(
			and(
				eq(timeEntries.user_id, user.id),
				gt(timeEntries.end_time, dtStart),
			),
		);

	let goalStatuses = [];

	for (let i = 0; i < userTimeGoals.length; i++) {
		
		let goalSummary = {
			id: userTimeGoals[i].id,
			name: userTimeGoals[i].name,
			code: userTimeGoals[i].code,
			status: "incomplete",
			duration: 0,
			duration_string: "0m",
			//minimum_duration: userTimeGoals[i].minimum_duration,
			//maximum_duration: userTimeGoals[i].maximum_duration,
			//children: userTimeGoals[i].children,
		};

		// for (let j = 0; j < userTimeGoals[i].children.length; j++) {
		// 	for (let k = 0; k < userTimeEntries.length; k++) {
		// 		if (userTimeEntries[k].time_bucket_id === userTimeGoals[i].children[j].id) {
		// 			goalSummary.duration += userTimeEntries[k].end_time - userTimeEntries[k].start_time;
		// 		}
		// 	}
		// }

		// goalSummary.duration_string = formatDuration(goalSummary.duration);

		// if (goalSummary.duration >= goalSummary.minimum_duration) {
		// 	goalSummary.status = "complete";
		// }

		// if (goalSummary.duration >= goalSummary.maximum_duration) {
		// 	goalSummary.status = "overdue";
		// }

		goalStatuses.push(goalSummary);
	}

	const test = await db.query.timeGoals.findMany({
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

	return test;
});
