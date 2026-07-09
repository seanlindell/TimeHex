import authorizeRequest from "~/utils/authorizeRequest";
import { ActionResult } from "~~/shared/types/view/ActionResult";

export default defineEventHandler(async (event) => {
	const user = await authorizeRequest(event);
	const { timeBucketId, startTime, endTime, description, newTags } = await readBody(event);

	const entryService = event.context.container.resolve("entryService");

	const newEntryId = await entryService.createEntry(user.id, {
		timeBucketId: Number(timeBucketId),
		startTime: Number(startTime),
		endTime: Number(endTime),
		description,
		newTags: newTags ?? [],
	});

	return new ActionResult<number | null>(
		newEntryId != null,
		newEntryId != null ? "Entry created" : "Could not create entry",
		newEntryId,
	);
});
