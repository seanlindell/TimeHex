import authorizeRequest from "~/utils/authorizeRequest";

export default defineEventHandler(async (event) => {
    const user = await authorizeRequest(event);

    const tagId = Number(event.context.params?.id);
    if (!(tagId > 0)) {
        return null;
    }

    const tagService = event.context.container.resolve("tagService");

    return await tagService.getTagById(tagId, user.id);
});
