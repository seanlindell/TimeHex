import { db } from "#shared/db/index";
import { timeBuckets } from "#shared/db/schema";
import { eq, and } from "drizzle-orm";
import authorizeRequest from "~/utils/authorizeRequest";

export default defineEventHandler(async (event) => {
    const user = await authorizeRequest(event);

    const buckets = await db
        .select()
        .from(timeBuckets)
        .where(
            and(
                eq(timeBuckets.user_id, user.id), 
                eq(timeBuckets.deleted, true)
            )
        )
        .orderBy(timeBuckets.code);

    return buckets;
});
