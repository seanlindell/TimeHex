import authorizeRequest from "~/utils/authorizeRequest";
import { db } from "~~/shared/db";
import { users } from "~~/shared/db/schema";
import { eq } from "drizzle-orm";


export default defineEventHandler(async (event) => {
    const user = await authorizeRequest(event);

    const loginMethods = await db
        .select({
            password: users.password,
            google: users.google_id,
        })
        .from(users)
        .where(eq(users.id, user.id));

    return {
        google: loginMethods[0]!.google != null,
        password: loginMethods[0]!.password != null,
    }
});