import authorizeRequest from "~/utils/authorizeRequest";

export default defineEventHandler(async (event) => {
	const user = await authorizeRequest(event);

	const flowService = event.context.container.resolve("flowService");

	return await flowService.getCurrentFlow(user.id);
});
