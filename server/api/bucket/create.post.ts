import authorizeRequest from "~/utils/authorizeRequest";
import { ActionResult } from "~~/shared/types/view/ActionResult";

export default defineEventHandler(async (event) => {
	const user = await authorizeRequest(event);
	const { name, code, color } = await readBody(event);

	const bucketService = event.context.container.resolve("bucketService");

	const created = await bucketService.createBucket(user.id, name, code, color);

	return new ActionResult<null>(
		created,
		created ? "Bucket created" : "Bucket not created",
		null,
	);
});
