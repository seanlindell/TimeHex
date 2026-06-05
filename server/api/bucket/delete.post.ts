import authorizeRequest from "~/utils/authorizeRequest";
import { ActionResult } from "~~/shared/types/view/ActionResult";

export default defineEventHandler(async (event) => {
	const user = await authorizeRequest(event);
	const { id } = await readBody(event);

	const bucketService = event.context.container.resolve("bucketService");

	const deleted = await bucketService.deleteBucket(Number(id), user.id);

	return new ActionResult<null>(
		deleted,
		deleted ? "Bucket deleted" : "Bucket not found or not authorized",
		null,
	);
});
