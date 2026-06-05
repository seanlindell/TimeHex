import authorizeRequest from "~/utils/authorizeRequest";

export default defineEventHandler(async (event) => {
    const user = await authorizeRequest(event);

    const bucketService = event.context.container.resolve("bucketService");

    return await bucketService.getDeletedBuckets(user.id);
});
