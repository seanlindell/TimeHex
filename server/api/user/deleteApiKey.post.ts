import authorizeRequest from "~/utils/authorizeRequest";
import { ActionResult } from "~~/shared/types/view/ActionResult";

export default defineEventHandler(async (event) => {
	const user = await authorizeRequest(event);
	const { id } = await readBody(event);

	const apiKeyService = event.context.container.resolve("apiKeyService");

	const deleted = await apiKeyService.deleteApiKey(user.id, Number(id));

	return new ActionResult<null>(
		deleted,
		deleted ? "API key deleted" : "id is required",
		null,
	);
});
