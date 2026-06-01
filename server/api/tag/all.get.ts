import authorizeRequest from "~/utils/authorizeRequest";

export default defineEventHandler(async (event) => {
    const user = await authorizeRequest(event);
    
    const tagService =  event.context.container.resolve("tagService");

    return tagService.getAllTags(user.id);
});