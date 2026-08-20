import authorizeRequest from "~/utils/authorizeRequest";
import { ActionResult } from "~~/shared/types/view/ActionResult";
import { FLOW_CONFLICT_MESSAGE } from "~/utils/server/services/interfaces/IFlowService";

export default defineEventHandler(async (event) => {
	const user = await authorizeRequest(event);
	const { timeBucketId, description, startTime, code, newTags } = await readBody(event);

	const flowService = event.context.container.resolve("flowService");

	const outcome = await flowService.replaceFlow(user.id, { timeBucketId, description, startTime, code, newTags });

	return new ActionResult<null>(
		outcome === "success",
		outcome === "success" ? "Flow updated" : outcome === "conflict" ? FLOW_CONFLICT_MESSAGE : "Could not update flow",
		null,
	);
});
