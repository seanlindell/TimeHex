import authorizeRequest from "~/utils/authorizeRequest";
import { ActionResult } from "~~/shared/types/view/ActionResult";
import { readJsonObject } from "~~/server/utils/readJsonObject";
import { parsePositiveInt32 } from "~~/shared/utils/inputValidation";

export default defineEventHandler(async (event) => {
	const user = await authorizeRequest(event);
	const body = await readJsonObject(event);
	const apiKeyId = parsePositiveInt32(body?.id);
	if (apiKeyId == null) {
		return new ActionResult<null>(false, "id is required", null);
	}

	const apiKeyService = resolve(event, "apiKeyService");

	const deleted = await apiKeyService.deleteApiKey(user.id, apiKeyId);

	return new ActionResult<null>(
		deleted,
		deleted ? "API key deleted" : "API key not found or not authorized",
		null,
	);
});
