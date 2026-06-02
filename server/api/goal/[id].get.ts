import authorizeRequest from "~/utils/authorizeRequest";

export default defineEventHandler(async (event) => {
	const user = await authorizeRequest(event);

	const goalId = Number(event.context.params?.id);
	if (!(goalId > 0)) {
		return null;
	}

	const goalService = event.context.container.resolve("goalService");

	return await goalService.getGoalById(goalId, user.id);
});
