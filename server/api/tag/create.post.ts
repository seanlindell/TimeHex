import authorizeRequest from "~/utils/authorizeRequest";
import { ActionResult } from "~~/shared/types/view/ActionResult";

export default defineEventHandler(async (event) => {
    const user = await authorizeRequest(event);
    const { name, code, color } = await readBody(event);

    const tagService = event.context.container.resolve("tagService");

    const result = await tagService.createTag(user.id, name, code, color);

    // Message carries the rejection reason: a client that posted a bad code or
    // color needs to be told which field it was.
    return new ActionResult<null>(
        result.success,
        result.success ? "Tag created" : result.error ?? "Tag not created",
        null,
    );
});
