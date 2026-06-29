import authorizeRequest from "~/utils/authorizeRequest";
import { ActionResult } from "~~/shared/types/view/ActionResult";

export default defineEventHandler(async (event) => {
	const user = await authorizeRequest(event);
	const { tagId, code } = await readBody(event);

	const flowService = event.context.container.resolve("flowService");

	const success = await flowService.addTagToCurrentFlow(user.id, { tagId, code });

	return new ActionResult<null>(
		success,
		success ? "Tag added to flow" : "Could not add tag to flow",
		null,
	);
});
