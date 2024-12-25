import { db } from "~/db/index";
import { timeEntries, timeBuckets, settings, timeZones } from "~/db/schema";
import { eq, gt, and, desc } from "drizzle-orm";
import { DateTime } from 'luxon';
import authorizeRequest from "~/utils/authorizeRequest";
import singleDayTimeStamps from "~/utils/singleDayTimeStamps";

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
	const finalTimeZone = userTimezone[0].timezoneName ?? "America/New_York"
	const { dayStart } = singleDayTimeStamps(
		DateTime.now().setZone(finalTimeZone),
		finalTimeZone,
	);

	const entries = await db
		.select()
		.from(timeEntries)
		.leftJoin(timeBuckets, eq(timeEntries.time_bucket_id, timeBuckets.id))
		.where(
			and(
				eq(timeEntries.user_id, user.id),
				gt(timeEntries.end_time, dayStart),
			),
		)
		.orderBy(desc(timeEntries.start_time));

	return entries;
});
