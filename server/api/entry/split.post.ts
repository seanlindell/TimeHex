import { db } from "#shared/db/index";
import { entryTags, timeEntries } from "#shared/db/schema";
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

	if (entry[0]!.user_id !== user.id) {
		return {
			statusCode: 403,
			body: JSON.stringify({
				message: "You are not authorized to edit this entry",
			}),
		};
	}

	const existingEntryTags = await db
		.select()
		.from(entryTags)
		.where(eq(timeEntries.id, id));

	const newEntryOne = await db.insert(timeEntries).values({
		user_id: user.id,
		time_bucket_id: entry[0]!.time_bucket_id ?? firstTimeBucketId,
		description: entry[0]!.description ?? firstDescription,
		start_time: entry[0]!.start_time,
		end_time: splitTimestamp,
	})
	.returning({ id: timeEntries.id });

	const newEntryTwo = await db.insert(timeEntries).values({
		user_id: user.id,
		time_bucket_id: entry[0]!.time_bucket_id ?? secondTimeBucketId,
		description: entry[0]!.description ?? secondDescription,
		start_time: splitTimestamp,
		end_time: entry[0]!.end_time,
	})
	.returning({ id: timeEntries.id });

	if (existingEntryTags.length > 0) {
		await db.insert(entryTags).values(
			existingEntryTags.map((tag) => ({
				entry_id: newEntryOne[0]!.id,
				tag_id: tag.tag_id,
			})),
		);
		await db.insert(entryTags).values(
			existingEntryTags.map((tag) => ({
				entry_id: newEntryTwo[0]!.id,
				tag_id: tag.tag_id,
			})),
		);
	}

	await db.delete(entryTags).where(eq(entryTags.entry_id, id));
	await db.delete(timeEntries).where(eq(timeEntries.id, id));

	const effectedDays = getDaysAcrossTimezones(entry[0]!.start_time, entry[0]!.end_time);
	
	for (const day of effectedDays) {
		await getDayRecords(event, day, true);
	}

	return {
		statusCode: 200,
		body: JSON.stringify({ message: "Entry split" }),
	};
});
