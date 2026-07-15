import authorizeRequest from "~/utils/authorizeRequest";

export default defineEventHandler(async (event) => {
	const user = await authorizeRequest(event);

	const bucketId = Number(event.context.params?.id);
	if (!(bucketId > 0)) {
		return null;
	}

	const bucketService = event.context.container.resolve("bucketService");

	return await bucketService.getDeleteImpact(bucketId, user.id);
});
