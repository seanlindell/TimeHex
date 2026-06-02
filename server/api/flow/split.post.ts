import authorizeRequest from "~/utils/authorizeRequest";
import { ActionResult } from "~~/shared/types/view/ActionResult";

export default defineEventHandler(async (event) => {
	const user = await authorizeRequest(event);
	const { timeBucketId, splitTimestamp, splitTimeAgo, description, code } = await readBody(event);

	const flowService = event.context.container.resolve("flowService");

	const success = await flowService.splitFlow(user.id, { timeBucketId, splitTimestamp, splitTimeAgo, description, code });

	return new ActionResult<null>(
		success,
		success ? "Flow split" : "Could not split flow",
		null,
	);
});
