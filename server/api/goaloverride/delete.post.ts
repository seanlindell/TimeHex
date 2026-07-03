import authorizeRequest from "~/utils/authorizeRequest";
import { ActionResult } from "~~/shared/types/view/ActionResult";

export default defineEventHandler(async (event) => {
	const user = await authorizeRequest(event);
	const { id } = await readBody(event);

	const goalOverrideService = event.context.container.resolve("goalOverrideService");

	const result = await goalOverrideService.deleteOverride(Number(id), user.id);

	// ResponseObject carries the user-facing rejection reason (null on success).
	return new ActionResult<string | null>(
		result.success,
		result.success ? "Goal override deleted" : "Could not delete goal override",
		result.error,
	);
});
