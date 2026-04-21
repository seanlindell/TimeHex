import { tags, timeEntries, entryTags } from "#shared/db/schema";
import { db } from "#shared/db/index";
import { and, eq, inArray } from "drizzle-orm";
import authorizeRequest from "~/utils/authorizeRequest";
import getDaysAcrossTimezones from "~/utils/getPotentiallyEffectedDays";
import getDayRecords from "~/utils/server/getDayRecords";

export default defineEventHandler(async (event) => {
	const user = await authorizeRequest(event);
	const { id, description, timeBucketId, startTime, endTime, newTags } =
		await readBody(event);

	const entry = await db
		.select()
		.from(timeEntries)
		.where(eq(timeEntries.id, id));


	const databaseTags = await db
		.select()
		.from(tags)
		.where(
			and(
				inArray(tags.id, newTags),
				eq(tags.user_id, user.id),
			),
		);

	if (entry.length > 0 && entry[0]!.user_id !== user.id) {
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

	if (newTags.length !== databaseTags.length) {
		return {
			statusCode: 400,
			body: JSON.stringify({ message: "You are not authorized to edit this entry" }),
		}
	}

	await db
		.update(timeEntries)
		.set({
			description: description ?? entry[0]!.description,
			start_time: startTime ?? entry[0]!.start_time,
			end_time: endTime ?? entry[0]!.end_time,
			time_bucket_id: timeBucketId ?? entry[0]!.time_bucket_id,
		})
		.where(eq(timeEntries.id, id));

	await db
		.delete(entryTags)
		.where(
			and(
				eq(entryTags.entry_id, id),
			),
		);

	if (newTags.length > 0) {
		await db
			.insert(entryTags)
			.values(
				newTags.map((tag: tagType) => ({
					entry_id: id,
					tag_id: tag,
				})),
			);
	}

	const effectedDays = getDaysAcrossTimezones(entry[0]!.start_time, entry[0]!.end_time);

	for (const day of effectedDays) {
		await getDayRecords(event, day, true);
	}

	return {
		statusCode: 200,
		body: JSON.stringify({ message: "Entry updated" }),
	};
});
