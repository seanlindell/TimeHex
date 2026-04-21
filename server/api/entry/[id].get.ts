import authorizeRequest from "~/utils/authorizeRequest";
import { db } from "#shared/db/index";
import { entryTags, timeEntries } from "#shared/db/schema";
import { eq, and } from "drizzle-orm";

export default defineEventHandler(async (event) => {
	const user = await authorizeRequest(event);
	const params = event.context?.params;

	if (params == undefined || params["id"] == undefined) {
		return {
			statusCode: 400,
			body: JSON.stringify({ message: "Invalid entry ID" }),
		};
	}

	const entry = await db
		.select()
		.from(timeEntries)
		.where(
			and(
				eq(timeEntries.id, Number(params.id)),
				eq(timeEntries.user_id, user.id),
			),
		);

	if (entry.length < 1) {
		return {
			statusCode: 401,
			body: JSON.stringify({ message: "You are not authorized to view this entry" }),
		};
	}

	const tagsForEntry = await db
		.select()
		.from(entryTags)
		.where(eq(entryTags.entry_id, entry[0]!.id));

	return {
		id: entry[0]!.id,
		start_time: entry[0]!.start_time,
		end_time: entry[0]!.end_time,
		description: entry[0]!.description,
		time_bucket_id: entry[0]!.time_bucket_id,
		formatted_duration: entry[0]!.end_time - entry[0]!.start_time,
		tag_ids: tagsForEntry.map((tag) => tag.tag_id),	
	};
});
