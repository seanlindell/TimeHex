import { assertAccountNotSuspended } from "~/utils/authorizeRequest";
import { ActionResult } from "~~/shared/types/view/ActionResult";
import type { NewApiKeyView } from "~~/shared/types/view/NewApiKeyView";

// Session-only on purpose: a leaked device token must not be able to mint more
// keys. That also means it bypasses `authorizeRequest`, so the suspension gate
// has to be applied by hand.
export default defineEventHandler(async (event) => {
	const { user } = await requireUserSession(event);
	await assertAccountNotSuspended(event, user.id);

	const { name, permission } = await readBody(event);

	const apiKeyService = event.context.container.resolve("apiKeyService");

	const newKey = await apiKeyService.createApiKey(user.id, name, permission);

	return new ActionResult<NewApiKeyView | null>(
		newKey != null,
		newKey != null ? "API key created" : "name and permission are required",
		newKey,
	);
});
