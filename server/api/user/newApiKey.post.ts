import { ActionResult } from "~~/shared/types/view/ActionResult";
import type { NewApiKeyView } from "~~/shared/types/view/NewApiKeyView";

export default defineEventHandler(async (event) => {
	const { user } = await requireUserSession(event);
	const { name, permission } = await readBody(event);

	const apiKeyService = event.context.container.resolve("apiKeyService");

	const newKey = await apiKeyService.createApiKey(user.id, name, permission);

	return new ActionResult<NewApiKeyView | null>(
		newKey != null,
		newKey != null ? "API key created" : "name and permission are required",
		newKey,
	);
});
