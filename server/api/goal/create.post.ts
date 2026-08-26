import authorizeRequest from "~/utils/authorizeRequest";
import { ActionResult } from "~~/shared/types/view/ActionResult";

export default defineEventHandler(async (event) => {
	const user = await authorizeRequest(event);
	const { name, code, color, weight, favorite, buckets, goalRanges } = await readBody(event);

	const goalService = event.context.container.resolve("goalService");

	const result = await goalService.createGoal(user.id, { name, code, color, weight, favorite, buckets, goalRanges });

	// Message carries the rejection reason: a client that posted a bad weight or
	// range needs to be told which field it was.
	return new ActionResult<null>(
		result.success,
		result.success ? "Goal created" : result.error ?? "Could not create goal",
		null,
	);
});
