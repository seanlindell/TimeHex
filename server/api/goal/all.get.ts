import authorizeRequest from "~/utils/authorizeRequest";

export default defineEventHandler(async (event) => {
	const user = await authorizeRequest(event);

	const goalService = event.context.container.resolve("goalService");

	return await goalService.getActiveGoals(user.id);
});
