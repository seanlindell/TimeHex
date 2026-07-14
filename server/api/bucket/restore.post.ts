import authorizeRequest from "~/utils/authorizeRequest";
import { ActionResult } from "~~/shared/types/view/ActionResult";

export default defineEventHandler(async (event) => {
	const user = await authorizeRequest(event);
	const { id } = await readBody(event);

	const bucketService = event.context.container.resolve("bucketService");

	const restored = await bucketService.restoreBucket(Number(id), user.id);

	return new ActionResult<null>(
		restored,
		restored ? "Bucket restored" : "Bucket not found, not deleted, or not authorized",
		null,
	);
});
