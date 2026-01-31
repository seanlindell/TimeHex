import { Resend } from "resend";
import authorizeRequest from "~/utils/authorizeRequest";
import { db } from "~~/shared/db";
import { emailVerificationTokens } from "~~/shared/db/schema";

export default defineEventHandler(async (event) => {
    const user = await authorizeRequest(event);

    if (!user.emailVerified) {
        return {
            statusCode: 400,
            message: "Email not verified"
        }
    }

    const resend = new Resend(process.env.RESEND_API_KEY);

    let appDomain = "https://timehex.net";
    if (process.env.NODE_ENV === "development") {
        appDomain = "https://localhost:3000";
    }
    else {
        appDomain = "https://timehex.net";
    }

    const token = crypto.randomUUID();

    await db.insert(emailVerificationTokens).values({
            user_id: user.id,
            sent_to: user.email,
            token: token,
            expires_at: Math.floor(Date.now() / 1000) + 60 * 60 * 1,
        });
    
    const response = await resend.emails.send({
        from: 'TimeHex <timehex@notifications.timehex.net>',
        to: [user.email],
        subject: 'TimeHex.net Password Reset',
        html: '<p>Please reset your password by clicking the link below:</p>' +
                `<p><a href="${appDomain}/resetpassword?token=${token}">Reset Password</a></p>` +
                '<p>or by pasting the following link into your browser:</p>' +
                `<p>${appDomain}/resetpassword?token=${token}</p>` +
                '<p>This link will expire in 1 hour.</p>'
    });

    if (response.error) {
        console.log(response.error);
        return {
            statusCode: 500,
            message: 'Error sending email'
        };
    }

    return {
        statusCode: 200,
        message: "Verification email sent",
    };
});