import authorizeRequest from "~/utils/authorizeRequest";
import { ActionResult } from "~~/shared/types/view/ActionResult";

export default defineEventHandler(async (event) => {
	const user = await authorizeRequest(event);
	const { name, code, color, weight, favorite, buckets, goalRanges } = await readBody(event);

	const goalService = event.context.container.resolve("goalService");

	const created = await goalService.createGoal(user.id, { name, code, color, weight, favorite, buckets, goalRanges });

	return new ActionResult<null>(
		created,
		created ? "Goal created" : "Could not create goal",
		null,
	);
});
