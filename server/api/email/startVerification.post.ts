import authorizeRequest from "~/utils/authorizeRequest";
import { db } from "~~/shared/db";
import { emailVerificationTokens } from "~~/shared/db/schema";
import { Resend } from 'resend';


export default defineEventHandler(async (event) => {
    const user = await authorizeRequest(event);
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
        expires_at: Math.floor(Date.now() / 1000) + 60 * 60 * 6,
    });

    const response = await resend.emails.send({
        from: 'TimeHex <timehex@notifications.timehex.net>',
        to: [user.email],
        subject: 'TimeHex.net Email Verification',
        html: '<p>Please verify your email by clicking the link below:</p>' +
              `<p><a href="${appDomain}/verifyemail?token=${token}">Verify Email</a></p>` +
              '<p>or by pasting the following link into your browser:</p>' +
              `<p>${appDomain}/verifyemail?token=${token}</p>` +
              '<p>This link will expire in 6 hours.</p>' +
              '<p>If you did not request this email, please ignore this message.</p>'
    });

    if (response.error) {
        console.log(response.error);
        throw createError({
            statusCode: 500,
            message: 'Error sending email',
        });
    }

    return {
        statusCode: 200,
        body: "Verification email sent",
    };
});