import { eq, or, lte } from "drizzle-orm";
import { db } from "~~/shared/db";
import { users, emailVerificationTokens } from "~~/shared/db/schema";


export default defineEventHandler(async (event) => {
    const { password, retypePassword, turnstileToken } = await readBody(event);
    let { token } = await readBody(event);

    const turnstileResponse = await verifyTurnstileToken(turnstileToken);
	
	if (turnstileResponse.success === false) {
		return {
			statusCode: 403,
			message: "Invalid Cloudflare Turnstile Attempt"
		}
	}

    if (!token) {
        return {
            statusCode: 400,
            message: "Token not provided"
        }
    }
    else {
        token = token as string;
    }

    if (!password) {
        return {
            statusCode: 400,
            message: "Password not provided"
        }
    }

    if (!retypePassword) {
        return {
            statusCode: 400,
            message: "Retype password not provided"
        }
    }

    if (password !==retypePassword) {
        return {
            statusCode: 400,
            message: "Passwords do not match"
        }
    }

    const tokenRecord = await db.select().from(emailVerificationTokens).where(eq(emailVerificationTokens.token, token));
    
    if (tokenRecord.length === 0) {
        return {
            statusCode: 404,
            message: "Invalid email verification token. Plesase make sure you copied the full link from the email.",
        };
    }

    const now = Math.floor(Date.now() / 1000);
    if (tokenRecord[0]!.expires_at < now) {
        return {
            statusCode: 400,
            message: "Token expired",
        };
    }

    await db
        .update(users)
        .set({ 
            password: await hashPassword(password)
        })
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