import type { H3Event } from "h3";
import { parsePlainObject } from "~~/shared/utils/inputValidation";

/**
 * Reads the request body and returns it when it is a plain JSON object, or
 * `null` for an empty (`undefined`), `null`, array, or primitive body.
 *
 * Uses Nitro's global `readBody` so existing endpoint unit tests that stub
 * global `readBody` continue to intercept it.
 */
export async function readJsonObject(event: H3Event): Promise<Record<string, unknown> | null> {
	const raw: unknown = await readBody(event);
	return parsePlainObject(raw);
}

/**
 * Variant for endpoints whose body is genuinely optional (e.g. `POST /api/flow/stop`,
 * where legacy clients send no body at all): an absent body (`undefined`) resolves
 * to `{}`, while a non-object JSON payload (`null`, array, primitive) resolves to `null`.
 */
export async function readOptionalJsonObject(event: H3Event): Promise<Record<string, unknown> | null> {
	const raw: unknown = await readBody(event);
	if (raw === undefined) return {};
	return parsePlainObject(raw);
}
