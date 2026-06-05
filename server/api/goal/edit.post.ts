import authorizeRequest from "~/utils/authorizeRequest";
import { ActionResult } from "~~/shared/types/view/ActionResult";

export default defineEventHandler(async (event) => {
	const user = await authorizeRequest(event);
	const { id, name, code, color, weight, favorite, buckets, goalRanges } = await readBody(event);

	const goalService = event.context.container.resolve("goalService");

	const updated = await goalService.updateGoal(user.id, Number(id), { name, code, color, weight, favorite, buckets, goalRanges });

	return new ActionResult<null>(
		updated,
		updated ? "Goal updated" : "Goal not found or not authorized",
		null,
	);
});
