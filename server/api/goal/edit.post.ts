import authorizeRequest from "~/utils/authorizeRequest";
import { ActionResult } from "~~/shared/types/view/ActionResult";

export default defineEventHandler(async (event) => {
	const user = await authorizeRequest(event);
	const { id, name, code, color, weight, favorite, buckets, goalRanges } = await readBody(event);

	const goalService = event.context.container.resolve("goalService");

	const result = await goalService.updateGoal(user.id, Number(id), { name, code, color, weight, favorite, buckets, goalRanges });

	// Message carries the rejection reason: a stale id (the goal was edited
	// elsewhere) needs a different answer than a missing or foreign goal.
	return new ActionResult<null>(
		result.success,
		result.success ? "Goal updated" : result.error ?? "Goal not found or not authorized.",
		null,
	);
});
