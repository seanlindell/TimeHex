import authorizeRequest from "~/utils/authorizeRequest";
import { ActionResult } from "~~/shared/types/view/ActionResult";

export default defineEventHandler(async (event) => {
    const user = await authorizeRequest(event);
    const { id } = await readBody(event);

    const tagService = event.context.container.resolve("tagService");

    const deleted = await tagService.deleteTag(Number(id), user.id);

    return new ActionResult<null>(
        deleted,
        deleted ? "Tag deleted" : "Tag not found or not authorized",
        null,
    );
});
