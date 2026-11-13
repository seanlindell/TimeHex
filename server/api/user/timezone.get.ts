import authorizeRequest from "~/utils/authorizeRequest";

export default defineEventHandler(async (event) => {
	const user = await authorizeRequest(event);

	const settingsService = resolve(event, "settingsService");

	return await settingsService.getUserTimezone(user.id);
});
