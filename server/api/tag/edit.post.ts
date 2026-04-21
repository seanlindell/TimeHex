import { eq } from "drizzle-orm";
import authorizeRequest from "~/utils/authorizeRequest";
import { db } from "~~/shared/db";
import { tags } from "~~/shared/db/schema";

export default defineEventHandler(async (event) => {
    const user = await authorizeRequest(event);
    const { id, name, color } =
        await readBody(event);

    const tag = await db
        .select()
        .from(tags)
        .where(eq(tags.id, id));

    if (tag.length > 0 && tag[0]!.user_id !== user.id) {
        return {
            statusCode: 403,
            message: "You are not authorized to edit this tag",
        };
    }

    if (!tag) {
        return {
            statusCode: 404,
            message: "Tag not found"
        };
    }

    await db
        .update(tags)
        .set({
            name: name ?? tag[0]!.name,
            color: color ?? tag[0]!.color,
        })
        .where(eq(tags.id, id));

    return {
        statusCode: 200,
        message: "Tag updated"
    };
});