export default defineEventHandler(async (event) => {
	const { user } = await requireUserSession(event);

	const settingsService = event.context.container.resolve("settingsService");

	return await settingsService.getUserSettings(user.id);
});
