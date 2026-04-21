import { db } from "#shared/db/index";
import {
	timeEntries,
	timeBuckets,
	settings,
	timeZones,
	timeFlows,
} from "#shared/db/schema";
import { eq, gt, lt, and, asc, sql } from "drizzle-orm";
import { DateTime } from "luxon";
import authorizeRequest from "~/utils/authorizeRequest";
import singleDayTimeStamps from "~/utils/singleDayTimeStamps";
import formatDuration from "~/utils/formatDuration";

export default defineEventHandler(async (event) => {
	const user = await authorizeRequest(event);

	const query = getQuery(event);

	let startTime = query.startTime?.valueOf() as number;
	let endTime = query.endTime?.valueOf() as number;
	const minimumDuration = query.minimumDuration?.valueOf() as number;
	const date = query.date?.valueOf() as string;

	const userTimezone = await db
		.select({
			timezoneId: settings.timezone_id,
			timezoneName: timeZones.name,
		})
		.from(settings)
		.leftJoin(timeZones, eq(settings.timezone_id, timeZones.id))
		.where(eq(settings.user_id, user.id));

	// First second of the current day
	const finalTimeZone = userTimezone[0]!.timezoneName ?? "America/New_York";

	let baseDate = null;
	if (date !== undefined) {
		const [year, month, day] = date.split("-").map(Number);
		baseDate = DateTime.fromObject({ year, month, day }, { zone: finalTimeZone });
	}
	baseDate = baseDate ?? DateTime.now().setZone(finalTimeZone);

	if (startTime == null) {
		const dayBoundaries = singleDayTimeStamps(
			baseDate.isValid ? baseDate.setZone(finalTimeZone) : DateTime.now().setZone(finalTimeZone),
			finalTimeZone
		);
		startTime = Math.floor(dayBoundaries.dayStart);
		endTime = Math.floor(dayBoundaries.dayEnd);
	}

	const entries = await db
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
				lt(timeEntries.end_time, endTime), // TODO: this condition should be changed based on the user's entry fill type
				gt(
					sql`${timeEntries.end_time} - ${timeEntries.start_time}`,
					minimumDuration ?? 0,
				),
			),
		)
		.orderBy(asc(timeEntries.start_time));

	// TODO: Crop first and last entry if the setting is enabled

	const timeFlow = await db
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

	if (timeFlow.length > 0) {
		timeFlow[0]!.end_time = DateTime.now().toSeconds();
		if (baseDate.toFormat("yyyy-MM-dd") == DateTime.now().setZone(finalTimeZone).toFormat("yyyy-MM-dd")) {
			entries.push(timeFlow[0]!);
		}
	}

	const entriesFormatted = entries.map((entry) => {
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
