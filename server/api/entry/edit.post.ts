import authorizeRequest from "~/utils/authorizeRequest";
import { ActionResult } from "~~/shared/types/view/ActionResult";

export default defineEventHandler(async (event) => {
	const user = await authorizeRequest(event);
	const { id, description, timeBucketId, startTime, endTime, newTags } = await readBody(event);

	const entryService = event.context.container.resolve("entryService");

	const updated = await entryService.editEntry(user.id, {
		id: Number(id),
		description,
		timeBucketId,
		startTime,
		endTime,
		newTags,
	});

	return new ActionResult<null>(
		updated,
		updated ? "Entry updated" : "Could not update entry",
		null,
	);
});
