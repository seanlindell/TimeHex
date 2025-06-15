import { db } from "~/db/index";
import {
	timeEntries,
	timeBuckets,
	settings,
	timeZones,
	timeFlows,
} from "~/db/schema";
import { eq, gt, lt, and, asc, sql, ne } from "drizzle-orm";
import { DateTime } from "luxon";
import authorizeRequest from "~/utils/authorizeRequest";
import singleDayTimeStamps from "~/utils/singleDayTimeStamps";
import formatDuration from "~/utils/formatDuration";

export default defineEventHandler(async (event) => {
	const user = await authorizeRequest(event);

	let query = getQuery(event);

	let startTime = query.startTime?.valueOf() as number;
	let endTime = query.endTime?.valueOf() as number;
	let minimumDuration = query.minimumDuration?.valueOf() as number;
	let date = query.date?.valueOf() as string;

	const userTimezone = await db
		.select({
			timezoneId: settings.timezone_id,
			timezoneName: timeZones.name,
		})
		.from(settings)
		.leftJoin(timeZones, eq(settings.timezone_id, timeZones.id))
		.where(eq(settings.user_id, user.id));

	// First second of the current day
	const finalTimeZone = userTimezone[0].timezoneName ?? "America/New_York";

	let baseDate = null;
	if (date !== undefined) {
		const [year, month, day] = date.split("-").map(Number);
		baseDate =DateTime.fromObject({ year, month, day });
	}
	baseDate = baseDate ?? DateTime.now();

	if (startTime == null) {
		const dayBoundaries = singleDayTimeStamps(
			baseDate.isValid ? baseDate.setZone(finalTimeZone) : DateTime.now().setZone(finalTimeZone),
			finalTimeZone,
		);

		startTime = Math.floor(dayBoundaries.dayStart);
		endTime = Math.floor(dayBoundaries.dayEnd);
	}

	if (startTime == null) {
		startTime = Math.floor(DateTime.now().toSeconds());
	}

	if (endTime == null) {
		endTime = Math.floor(DateTime.now().toSeconds());
	}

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
				gt(timeEntries.end_time, startTime),
				lt(timeEntries.start_time, endTime),
				gt(
					sql`${timeEntries.end_time} - ${timeEntries.start_time}`,
					minimumDuration ?? 0,
				),
			),
		)
		.orderBy(asc(timeEntries.start_time));

	// TODO: Crop first and last entry if the setting is enabled

	let timeFlow = await db
		.select({
			id: timeFlows.id,
			start_time: timeFlows.start_time,
			end_time: timeFlows.start_time,
			description: timeFlows.description,
			time_bucket_id: timeBuckets.id,
			time_bucket_name: timeBuckets.name,
			time_bucket_code: timeBuckets.code,
			time_bucket_color: timeBuckets.color,
			formatted_duration: timeFlows.description,
		})
		.from(timeFlows)
		.where(eq(timeFlows.user_id, user.id))
		.leftJoin(timeBuckets, eq(timeFlows.time_bucket_id, timeBuckets.id));

	timeFlow[0].end_time = DateTime.now().toSeconds();
	if (baseDate.toFormat("yyyy-MM-dd") == DateTime.now().setZone(finalTimeZone).toFormat("yyyy-MM-dd")) {
		entries.push(timeFlow[0]);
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
