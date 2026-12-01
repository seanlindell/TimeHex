import { stashOAuthSignupTimezone } from "~~/server/utils/oauthSignupTimezone";

export default defineEventHandler((event) => {
    if (!isAppleWebOAuthConfigured()) {
        return sendRedirect(event, "/login?error=apple_oauth_failed");
    }

    stashOAuthSignupTimezone(event, "apple");
    return sendRedirect(event, "/api/auth/appleweb");
});
