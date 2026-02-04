import { users } from "~~/shared/db/schema";
import sendPasswordResetEmail from "~/utils/server/sendPasswordResetEmail";
import { db } from "~~/shared/db";
import { eq } from "drizzle-orm";

export default defineEventHandler(async (event) => {

    const { email, turnstileToken } = await readBody(event);

    if (!email) {
        return {
            statusCode: 400,
            message: "Email is required"
        };
    }

    if (!turnstileToken) {
        return {
            statusCode: 400,
            message: "Turnstile token is required"
        };
    }

    const turnstile = await verifyTurnstileToken(turnstileToken);

    if (!turnstile) {
        return {
            statusCode: 400,
            message: "Invalid turnstile token"
        };
    }

    const user = await db
        .select({
            id: users.id,
            username: users.username,
            email: users.email,
            email_verified: users.email_verified,
        })
        .from(users)
        .where(eq(users.email, email));

    if (!user || !user[0]?.email || !user[0]?.email_verified) {
        return {
            statusCode: 401,
            message: "Invalid email"
        };
    }

    const success = await sendPasswordResetEmail(event, email);

    if (!success) {
        return {
            statusCode: 500,
            message: "Error sending password reset email"
        };
    }
    return {
        statusCode: 200,
        message: "Password reset email sent"
    };

});