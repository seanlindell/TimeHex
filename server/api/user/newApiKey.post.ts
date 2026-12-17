import { assertAccountActive, sessionVersionOf } from "~/utils/authorizeRequest";
import { CredentialSupersededError } from "~/utils/server/services/interfaces/IApiKeyService";
import { ActionResult } from "~~/shared/types/view/ActionResult";
import type { NewApiKeyView } from "~~/shared/types/view/NewApiKeyView";
import { readJsonObject } from "~~/server/utils/readJsonObject";
import { parseApiKeyName } from "~~/shared/utils/inputValidation";

// Session-only on purpose: a leaked device token must not be able to mint more
// keys. That also means it bypasses `authorizeRequest`, so the suspension gate
// has to be applied by hand.
export default defineEventHandler(async (event) => {
	const session = await requireUserSession(event);
	await assertAccountActive(event, session);
	const { user } = session;

	const body = await readJsonObject(event);
	const normalizedName = parseApiKeyName(body?.name);
	const permission = body?.permission;
	if (normalizedName == null || (permission !== "read_only" && permission !== "edit")) {
		return new ActionResult<NewApiKeyView | null>(false, "name and permission are required", null);
	}

	const apiKeyService = resolve(event, "apiKeyService");

	// Under this session's version, so a key cannot be minted by a session a
	// password reset or change is ending at this moment (#287).
	let newKey;
	try {
		newKey = await apiKeyService.createApiKey(user.id, normalizedName, permission, sessionVersionOf(session));
	} catch (error) {
		if (error instanceof CredentialSupersededError) {
			await clearUserSession(event);
			throw createError({
				statusCode: 401,
				statusMessage: "This session has ended. Please sign in again.",
				data: { code: "session_revoked" },
			});
		}
		throw error;
	}

	return new ActionResult<NewApiKeyView | null>(
		newKey != null,
		newKey != null ? "API key created" : "name and permission are required",
		newKey,
	);
});
