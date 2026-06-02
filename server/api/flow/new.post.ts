import authorizeRequest from "~/utils/authorizeRequest";
import { ActionResult } from "~~/shared/types/view/ActionResult";

export default defineEventHandler(async (event) => {
	const user = await authorizeRequest(event);
	const { timeBucketId, description, startTime, code, newTags } = await readBody(event);

	const flowService = event.context.container.resolve("flowService");

	const success = await flowService.newFlow(user.id, { timeBucketId, description, startTime, code, newTags });

	return new ActionResult<null>(
		success,
		success ? "Flow saved" : "Could not start flow",
		null,
	);
});
