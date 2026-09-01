import authorizeRequest from "~/utils/authorizeRequest";
import { ActionResult } from "~~/shared/types/view/ActionResult";

export default defineEventHandler(async (event) => {
	const user = await authorizeRequest(event);
	const { id, name, code, color } = await readBody(event);

	const bucketService = event.context.container.resolve("bucketService");

	const result = await bucketService.updateBucket(Number(id), user.id, name, code, color);

	return new ActionResult<null>(
		result.success,
		result.success ? "Bucket updated" : result.error ?? "Bucket not found or not authorized",
		null,
	);
});
