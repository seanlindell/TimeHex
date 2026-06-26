import authorizeRequest from "~/utils/authorizeRequest";

export default defineEventHandler(async (event) => {
	const user = await authorizeRequest(event);

	const settingsService = event.context.container.resolve("settingsService");

	return await settingsService.getUserTimezone(user.id);
});
