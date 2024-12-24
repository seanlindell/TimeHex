import { db } from "~/db/index";
import { timeEntries, timeBuckets, settings, timeZones } from "~/db/schema";
import { eq, gt, and, desc } from "drizzle-orm";
import authorizeRequest from "~/utils/authorizeRequest";
import singleDayTimeStamps from "~/utils/singleDayTimeStamps";
import { time } from "drizzle-orm/mysql-core";

export default defineEventHandler(async (event) => {
	const user = await authorizeRequest(event);
	const userTimezone = await db
		.select({
			timezoneId: settings.timezone_id,
			timezoneName: timeZones.name,
		})
		.from(settings)
		.leftJoin(timeZones, eq(settings.timezone_id, timeZones.id))
		.where(eq(settings.user_id, user.id));

	// First second of the current day
	// const { dayStart } = singleDayTimeStamps(
	// 	//useDayjs().tz(userTimezone[0].timezoneName ?? "America/New_York").toDate(),
	// 	Date.now(),
	// 	userTimezone[0].timezoneName ?? "America/New_York",
	// );

	// const entries = await db
	// 	.select()
	// 	.from(timeEntries)
	// 	.leftJoin(timeBuckets, eq(timeEntries.time_bucket_id, timeBuckets.id))
	// 	.where(
	// 		and(
	// 			eq(timeEntries.user_id, user.id),
	// 			gt(timeEntries.end_time, dayStart),
	// 		),
	// 	)
	// 	.orderBy(desc(timeEntries.start_time));

	const entries = [{
		time_entries: {
			id: 1,
			user_id: 1,
			time_bucket_id: 1,
			description: "test",
			start_time: 1,
			end_time: 1,
			code: "TEST",
		},
		time_buckets: {
			id: 1,
			name: "test",
			code: "test",
			color: "test",
		},
	}];
	return entries;
});
