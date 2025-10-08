import { db } from "~/db/index";
import { timeEntries } from "~/db/schema";
import { eq } from "drizzle-orm/expressions";
import authorizeRequest from "~/utils/authorizeRequest";
import getDaysAcrossTimezones from "~/utils/getPotentiallyEffectedDays";
import getDayRecords from "~/utils/server/getDayRecords";

export default defineEventHandler(async (event) => {
	const user = await authorizeRequest(event);

	const {
		id,
		firstTimeBucketId,
		secondTimeBucketId,
		firstDescription,
		secondDescription,
		splitTimestamp,
	} = await readBody(event);

	const entry = await db
		.select()
		.from(timeEntries)
		.where(eq(timeEntries.id, id));

	if (entry.length === 0) {
		return {
			statusCode: 404,
			body: JSON.stringify({ message: "Entry not found" }),
		};
	}

	if (entry[0].user_id !== user.id) {
		return {
			statusCode: 403,
			body: JSON.stringify({
				message: "You are not authorized to edit this entry",
			}),
		};
	}

	await db.insert(timeEntries).values({
		user_id: user.id,
		time_bucket_id: entry[0].time_bucket_id ?? firstTimeBucketId,
		description: entry[0].description ?? firstDescription,
		start_time: entry[0].start_time,
		end_time: splitTimestamp,
	});

	await db.insert(timeEntries).values({
		user_id: user.id,
		time_bucket_id: entry[0].time_bucket_id ?? secondTimeBucketId,
		description: entry[0].description ?? secondDescription,
		start_time: splitTimestamp,
		end_time: entry[0].end_time,
	});

	await db.delete(timeEntries).where(eq(timeEntries.id, id));

	const effectedDays = getDaysAcrossTimezones(entry[0].start_time, entry[0].end_time);
	console.log(effectedDays);
	
	for (const day of effectedDays) {
		console.log(day);
		await getDayRecords(event, day, true);
	}

	return {
		statusCode: 200,
		body: JSON.stringify({ message: "Entry split" }),
	};
});
