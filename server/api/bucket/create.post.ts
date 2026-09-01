import authorizeRequest from "~/utils/authorizeRequest";
import { ActionResult } from "~~/shared/types/view/ActionResult";

export default defineEventHandler(async (event) => {
	const user = await authorizeRequest(event);
	const { name, code, color } = await readBody(event);

	const bucketService = event.context.container.resolve("bucketService");

	const result = await bucketService.createBucket(user.id, name, code, color);

	// Message carries the rejection reason: a client that posted a bad code or
	// color needs to be told which field it was.
	return new ActionResult<null>(
		result.success,
		result.success ? "Bucket created" : result.error ?? "Bucket not created",
		null,
	);
});
