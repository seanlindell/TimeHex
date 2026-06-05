import authorizeRequest from "~/utils/authorizeRequest";
import { ActionResult } from "~~/shared/types/view/ActionResult";

export default defineEventHandler(async (event) => {
	const user = await authorizeRequest(event);
	const { id } = await readBody(event);

	const goalService = event.context.container.resolve("goalService");

	const deleted = await goalService.deleteGoal(Number(id), user.id);

	return new ActionResult<null>(
		deleted,
		deleted ? "Goal deleted" : "You are not authorized to edit this goal",
		null,
	);
});
