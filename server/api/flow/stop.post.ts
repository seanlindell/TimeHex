import authorizeRequest from "~/utils/authorizeRequest";
import { ActionResult } from "~~/shared/types/view/ActionResult";
import { FLOW_CONFLICT_MESSAGE } from "~/utils/server/services/interfaces/IFlowService";

export default defineEventHandler(async (event) => {
	const user = await authorizeRequest(event);

	const flowService = event.context.container.resolve("flowService");

	const outcome = await flowService.stopFlow(user.id);

	return new ActionResult<null>(
		outcome === "success",
		outcome === "success" ? "Stop flow success" : outcome === "conflict" ? FLOW_CONFLICT_MESSAGE : "No flows found",
		null,
	);
});
