import authorizeRequest from "~/utils/authorizeRequest";
import { ActionResult } from "~~/shared/types/view/ActionResult";
import { FLOW_CONFLICT_MESSAGE } from "~/utils/server/services/interfaces/IFlowService";

export default defineEventHandler(async (event) => {
	const user = await authorizeRequest(event);
	const { timeBucketId, splitTimestamp, splitTimeAgo, description, code } = await readBody(event);

	const flowService = event.context.container.resolve("flowService");

	const outcome = await flowService.splitFlow(user.id, { timeBucketId, splitTimestamp, splitTimeAgo, description, code });

	return new ActionResult<null>(
		outcome === "success",
		outcome === "success" ? "Flow split" : outcome === "conflict" ? FLOW_CONFLICT_MESSAGE : "Could not split flow",
		null,
	);
});
