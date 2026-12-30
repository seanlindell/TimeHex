import authorizeRequest from "~/utils/authorizeRequest";
import { readJsonObject } from "~~/server/utils/readJsonObject";
import { ActionResult } from "~~/shared/types/view/ActionResult";
import { parsePositiveInt32 } from "~~/shared/utils/inputValidation";

export default defineEventHandler(async (event) => {
	const user = await authorizeRequest(event);
	const body = await readJsonObject(event);
	const id = parsePositiveInt32(body?.id);
	const disconnected = id != null && await resolve(event, "oauthService").disconnectApp(user.id, id);
	return new ActionResult<null>(disconnected, disconnected ? "App disconnected" : "App not found or not authorized", null);
});
