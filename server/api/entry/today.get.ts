import { db } from "#shared/db/index";
import {
	timeEntries,
	timeBuckets,
	settings,
	timeZones,
	timeFlows,
} from "#shared/db/schema";
import { eq, gt, and, asc } from "drizzle-orm";
import { DateTime } from "luxon";
import authorizeRequest from "~/utils/authorizeRequest";
import singleDayTimeStamps from "~/utils/singleDayTimeStamps";
import formatDuration from "~/utils/formatDuration";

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

	const userSettings = await db
		.select({
			entryFillType: settings.entry_fill_type,
		})
		.from(settings)
		.where(eq(settings.user_id, user.id));

	// First second of the current day
	const finalTimeZone = userTimezone[0].timezoneName ?? "America/New_York";
	const { dayStart } = singleDayTimeStamps(
		DateTime.now().setZone(finalTimeZone),
		finalTimeZone,
	);

	let entries = await db
		.select({
			id: timeEntries.id,
			start_time: timeEntries.start_time,
			end_time: timeEntries.end_time,
			description: timeEntries.description,
			time_bucket_id: timeBuckets.id,
			time_bucket_name: timeBuckets.name,
			time_bucket_code: timeBuckets.code,
			time_bucket_color: timeBuckets.color,
			formatted_duration: timeEntries.description,
		})
		.from(timeEntries)
		.leftJoin(timeBuckets, eq(timeEntries.time_bucket_id, timeBuckets.id))
		.where(
			and(
				eq(timeEntries.user_id, user.id), 
				userSettings[0].entryFillType === "start_time" ? gt(timeEntries.start_time, dayStart) : gt(timeEntries.end_time, dayStart)
			),
		)
		.orderBy(asc(timeEntries.start_time));

	if (userSettings[0].entryFillType === "split_time" && entries.length > 0 && entries[0].start_time < dayStart) {
		entries[0].start_time = dayStart;
	}

	let entriesFormatted = entries.map((entry) => {
		return {
			id: entry.id,
			start_time: entry.start_time,
			end_time: entry.end_time,
			description: entry.description,
			time_bucket_id: entry.time_bucket_id,
			time_bucket_name: entry.time_bucket_name,
			time_bucket_code: entry.time_bucket_code,
			time_bucket_color: entry.time_bucket_color,
			code: entry.time_bucket_code,
			formatted_duration: formatDuration(entry.end_time - entry.start_time),
		};
	});

	return entriesFormatted;
});
