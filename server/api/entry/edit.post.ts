import { timeEntries } from "~/db/schema";
import { db } from "~/db/index";
import { eq } from "drizzle-orm";
import authorizeRequest from "~/utils/authorizeRequest";
import getDaysAcrossTimezones from "~/utils/getPotentiallyEffectedDays";
import getDayRecords from "~/utils/server/getDayRecords";

export default defineEventHandler(async (event) => {
	const user = await authorizeRequest(event);
	const { id, description, timeBucketId, startTime, endTime } =
		await readBody(event);

	const entry = await db
		.select()
		.from(timeEntries)
		.where(eq(timeEntries.id, id));

	if (entry.length > 0 && entry[0].user_id !== user.id) {
		return {
			statusCode: 403,
			body: JSON.stringify({
				message: "You are not authorized to edit this entry",
			}),
		};
	}

	if (!entry) {
		return {
			statusCode: 404,
			body: JSON.stringify({ message: "Entry not found" }),
		};
	}

	await db
		.update(timeEntries)
		.set({
			description: description ?? entry[0].description,
			start_time: startTime ?? entry[0].start_time,
			end_time: endTime ?? entry[0].end_time,
			time_bucket_id: timeBucketId ?? entry[0].time_bucket_id,
		})
		.where(eq(timeEntries.id, id));

	const effectedDays = getDaysAcrossTimezones(entry[0].start_time, entry[0].end_time);
	console.log(effectedDays);

	for (const day of effectedDays) {
		console.log(day);
		await getDayRecords(event, day, true);
	}

	return {
		statusCode: 200,
		body: JSON.stringify({ message: "Entry updated" }),
	};
});
