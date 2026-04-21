import { and, eq } from "drizzle-orm";
import authorizeRequest from "~/utils/authorizeRequest";
import { db } from "~~/shared/db";
import { timeEntries } from "~~/shared/db/schema";


export default defineEventHandler(async (event) => {

    const user = await authorizeRequest(event);
    const { id } = await readBody(event);

    const entry = await db
        .select()
        .from(timeEntries)
        .where(
            and(
                eq(timeEntries.user_id, user.id),
                eq(timeEntries.id, id)
            )
        );

    if (entry.length > 0 && entry[0]!.user_id !== user.id) {
        return {
            statusCode: 403,
            message: "You are not authorized to delete this entry",

        };
    }

    if (!entry) {
        return {
            statusCode: 404,
            message: "Entry not found",
        };
    }

    await db
        .delete(timeEntries)
        .where(
            and(
                eq(timeEntries.user_id, user.id),
                eq(timeEntries.id, id)
            )
        );

    return {
        statusCode: 200,
        message: "Entry deleted",
    };
});