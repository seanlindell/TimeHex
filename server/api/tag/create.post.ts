import authorizeRequest from "~/utils/authorizeRequest";
import { db } from "~~/shared/db";
import { tags } from "~~/shared/db/schema";

export default defineEventHandler(async (event) => {
    const user = await authorizeRequest(event);
    const { name, color } = await readBody(event);

    await db
        .insert(tags)
        .values({
            name: name,
            color: color,
            user_id: user.id,
        });

    return {
        statusCode: 200,
        message: "Tag created",
    };
});