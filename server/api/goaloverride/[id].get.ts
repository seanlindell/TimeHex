import authorizeRequest from "~/utils/authorizeRequest";

export default defineEventHandler(async (event) => {
	const user = await authorizeRequest(event);

	const overrideId = Number(event.context.params?.id);
	if (!(overrideId > 0)) {
		return null;
	}

	const goalOverrideService = event.context.container.resolve("goalOverrideService");

	return await goalOverrideService.getOverrideById(overrideId, user.id);
});
