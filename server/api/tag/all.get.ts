import { eq } from "drizzle-orm";
import authorizeRequest from "~/utils/authorizeRequest";
import { db } from "~~/shared/db";
import { tags } from "~~/shared/db/schema";

export default defineEventHandler(async (event) => {
    const user = await authorizeRequest(event);

    const userTags = await db
        .select()
        .from(tags)
        .where(eq(tags.user_id, user.id));

    return userTags;
});