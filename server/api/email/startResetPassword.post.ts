import authorizeRequest from "~/utils/authorizeRequest";
import sendPasswordResetEmail from "~/utils/server/sendPasswordResetEmail";

export default defineEventHandler(async (event) => {
    const user = await authorizeRequest(event);

    if (!user.emailVerified) {
        return {
            statusCode: 400,
            message: "Email not verified"
        }
    }

    const response = await sendPasswordResetEmail(event, user.email);

    if (!response) {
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