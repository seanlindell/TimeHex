import authorizeRequest from "~/utils/authorizeRequest";
import { ActionResult } from "~~/shared/types/view/ActionResult";

export default defineEventHandler(async (event) => {
	const user = await authorizeRequest(event);
	const { timeBucketId, description, startTime, code, newTags } = await readBody(event);

	const flowService = event.context.container.resolve("flowService");

	const success = await flowService.replaceFlow(user.id, { timeBucketId, description, startTime, code, newTags });

	return new ActionResult<null>(
		success,
		success ? "Flow updated" : "Could not update flow",
		null,
	);
});
