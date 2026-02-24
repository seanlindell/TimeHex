import { and, eq } from "drizzle-orm";
import authorizeRequest from "~/utils/authorizeRequest";
import { db } from "~~/shared/db";
import { tags } from "~~/shared/db/schema";

export default defineEventHandler(async (event) => {
    const user = await authorizeRequest(event);
    const params = event.context.params;

    // Validate the ID as an integer
    if (
        params != undefined &&
        params["id"] !== undefined &&
        !Number.isInteger(Number(params.id))
    ) {
        return { 
            statusCode: 400, 
            message: "Invalid user ID" 
        };
    }

    const tag = await db
        .select()
        .from(tags)
        .where(
            and(
                eq(tags.id, Number(params?.id)),
                eq(tags.user_id, user.id),
            ),
        );

    if (tag.length < 1) {
        return {
            statusCode: 401,
            message: "You are not authorized to view this tag",
        };
    }

    return tag[0];
});