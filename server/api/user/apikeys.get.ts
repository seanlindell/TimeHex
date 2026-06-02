export default defineEventHandler(async (event) => {
	const { user } = await requireUserSession(event);

	const apiKeyService = event.context.container.resolve("apiKeyService");

	return await apiKeyService.getApiKeys(user.id);
});
