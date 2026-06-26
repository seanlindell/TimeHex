import authorizeRequest from "~/utils/authorizeRequest";
import { ActionResult } from "~~/shared/types/view/ActionResult";

export default defineEventHandler(async (event) => {
	const user = await authorizeRequest(event);

	const { timezoneName } = await readBody(event);

	if (typeof timezoneName !== "string" || timezoneName.trim() === "") {
		return new ActionResult<null>(false, "A timezone name is required", null);
	}

	const settingsService = event.context.container.resolve("settingsService");

	const result = await settingsService.updateTimezoneByName(user.id, user.username, timezoneName);

	return new ActionResult<null>(result.Success, result.Message, null);
});
