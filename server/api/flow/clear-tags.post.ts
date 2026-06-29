import authorizeRequest from "~/utils/authorizeRequest";
import { ActionResult } from "~~/shared/types/view/ActionResult";

export default defineEventHandler(async (event) => {
	const user = await authorizeRequest(event);

	const flowService = event.context.container.resolve("flowService");

	const success = await flowService.clearCurrentFlowTags(user.id);

	return new ActionResult<null>(
		success,
		success ? "Flow tags cleared" : "No running flow",
		null,
	);
});
