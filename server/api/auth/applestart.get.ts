import { stashOAuthSignupTimezone } from "~~/server/utils/oauthSignupTimezone";

export default defineEventHandler((event) => {
    if (!isAppleWebOAuthConfigured()) {
        return sendRedirect(event, "/login?error=apple_oauth_failed");
    }

    deleteCookie(event, "apple_link", { path: "/api/auth/appleweb", sameSite: "none", secure: true });
    stashOAuthSignupTimezone(event, "apple");
    return sendRedirect(event, "/api/auth/appleweb");
});
