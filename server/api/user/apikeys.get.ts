import authorizeRequest from "~/utils/authorizeRequest";

export default defineEventHandler(async (event) => {
	const user = await authorizeRequest(event);

	const apiKeyService = event.context.container.resolve("apiKeyService");

	return await apiKeyService.getApiKeys(user.id);
});
