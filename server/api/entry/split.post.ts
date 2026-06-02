import authorizeRequest from "~/utils/authorizeRequest";
import { ActionResult } from "~~/shared/types/view/ActionResult";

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

	const entryService = event.context.container.resolve("entryService");

	const split = await entryService.splitEntry(user.id, {
		id: Number(id),
		firstTimeBucketId,
		secondTimeBucketId,
		firstDescription,
		secondDescription,
		splitTimestamp,
	});

	return new ActionResult<null>(
		split,
		split ? "Entry split" : "Could not split entry",
		null,
	);
});
