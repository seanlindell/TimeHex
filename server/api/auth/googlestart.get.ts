import { withServerBaseUrl } from "~~/server/utils/appBaseUrl";
import { stashOAuthSignupTimezone } from "~~/server/utils/oauthSignupTimezone";

// nuxt-auth-utils owns OAuth CSRF state; this cookie records sign-in intent.
export default defineEventHandler(async (event) => {
    if (!isGoogleOAuthConfigured()) {
        return sendRedirect(event, withServerBaseUrl(event, "/login?error=google_oauth_failed"));
    }

    deleteCookie(event, "google_link_state", { path: "/" });
    deleteCookie(event, "google_link_user", { path: "/" });
    stashOAuthSignupTimezone(event, "google");
    const state = crypto.randomUUID();
    setCookie(event, "google_signin_state", state, {
        httpOnly: true,
        secure: !import.meta.dev,
        sameSite: "lax",
        maxAge: 60 * 10,
        path: "/",
    });

    return sendRedirect(event, withServerBaseUrl(event, "/api/auth/google"));
});
