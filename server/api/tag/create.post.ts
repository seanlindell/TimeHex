import authorizeRequest from "~/utils/authorizeRequest";
import { ActionResult } from "~~/shared/types/view/ActionResult";

export default defineEventHandler(async (event) => {
    const user = await authorizeRequest(event);
    const { name, code, color } = await readBody(event);

    const tagService = event.context.container.resolve("tagService");

    const created = await tagService.createTag(user.id, name, code, color);

    return new ActionResult<null>(
        created,
        created ? "Tag created" : "Tag not created",
        null,
    );
});
