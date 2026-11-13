import authorizeRequest from "~/utils/authorizeRequest";

export default defineEventHandler(async (event) => {
	const user = await authorizeRequest(event);

	const apiKeyService = resolve(event, "apiKeyService");

	return await apiKeyService.getApiKeys(user.id);
});
