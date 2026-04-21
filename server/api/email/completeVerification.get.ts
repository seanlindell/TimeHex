import { eq, lte, or } from "drizzle-orm";
import { db } from "~~/shared/db";
import { emailVerificationTokens, users } from "~~/shared/db/schema";

export default defineEventHandler(async (event) => {
    let { token } = getQuery(event);

    if (!token) {
        token = null;
        return ({
            statusCode: 400,
            message: "Token not provided",
        });
    }
    else {
        token = token as string;
    }

    const tokenRecord = await db.select().from(emailVerificationTokens).where(eq(emailVerificationTokens.token, token));
    
    if (tokenRecord.length === 0) {
        return ({
            statusCode: 404,
            message: "Invalid email verification token. Plesase make sure you copied the full link from the email.",
        });
    }

    const tokenUser = await db.select().from(users).where(eq(users.id, tokenRecord[0]!.user_id));


    if (tokenUser[0]!.email !== tokenRecord[0]!.sent_to) {
        return ({
            statusCode: 403,
            message: "This account's email does not match the email the verification token was sent to",
        });
    }


    const now = Math.floor(Date.now() / 1000);
    if (tokenRecord[0]!.expires_at < now) {
        return ({
            statusCode: 400,
            message: "Token expired",
        });
    }

    await db
        .update(users)
        .set({ email_verified: true })
        .where(eq(users.id, tokenRecord[0]!.user_id));

    const currentTime = Math.floor(Date.now() / 1000);

    await db
        .delete(emailVerificationTokens)
        .where(
            or(
                lte(emailVerificationTokens.expires_at, currentTime),
                eq(emailVerificationTokens.id, tokenRecord[0]!.id)
            )
        );

    return {
        statusCode: 200,
        message: "Email verified",
    };
});