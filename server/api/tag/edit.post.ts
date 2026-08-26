import authorizeRequest from "~/utils/authorizeRequest";
import { ActionResult } from "~~/shared/types/view/ActionResult";

export default defineEventHandler(async (event) => {
    const user = await authorizeRequest(event);
    const { id, name, code, color } = await readBody(event);

    const tagService = event.context.container.resolve("tagService");

    const result = await tagService.updateTag(Number(id), user.id, name, code, color);

    return new ActionResult<null>(
        result.success,
        result.success ? "Tag updated" : result.error ?? "Tag not found or not authorized",
        null,
    );
});
