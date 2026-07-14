import authorizeRequest from "~/utils/authorizeRequest";
import { ActionResult } from "~~/shared/types/view/ActionResult";

export default defineEventHandler(async (event) => {
	const user = await authorizeRequest(event);
	const { id } = await readBody(event);

	const bucketService = event.context.container.resolve("bucketService");

	const deleted = await bucketService.permanentlyDeleteBucket(Number(id), user.id);

	return new ActionResult<null>(
		deleted,
		deleted ? "Bucket permanently deleted" : "Bucket not found, not soft-deleted, or not authorized",
		null,
	);
});
