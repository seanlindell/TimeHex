import authorizeRequest from "~/utils/authorizeRequest";
import { ActionResult } from "~~/shared/types/view/ActionResult";

export default defineEventHandler(async (event) => {
	const user = await authorizeRequest(event);
	const { id, timeGoalId, date, minimum, maximum, reason } = await readBody(event);

	const goalOverrideService = event.context.container.resolve("goalOverrideService");

	const result = await goalOverrideService.updateOverride(user.id, Number(id), {
		timeGoalId: Number(timeGoalId),
		date: String(date),
		minimum: minimum == null ? null : Number(minimum),
		maximum: maximum == null ? null : Number(maximum),
		reason: String(reason ?? ""),
	});

	// ResponseObject carries the user-facing rejection reason (null on success).
	return new ActionResult<string | null>(
		result.success,
		result.success ? "Goal override updated" : "Could not update goal override",
		result.error,
	);
});
