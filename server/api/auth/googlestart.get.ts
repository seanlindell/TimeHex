// nuxt-auth-utils owns OAuth CSRF state; this cookie records sign-in intent.
export default defineEventHandler(async (event) => {
    if (!isGoogleOAuthConfigured()) {
        return sendRedirect(event, "/login?error=google_oauth_failed");
    }

    deleteCookie(event, "google_link_state", { path: "/" });
    deleteCookie(event, "google_link_user", { path: "/" });
    const state = crypto.randomUUID();
    setCookie(event, "google_signin_state", state, {
        httpOnly: true,
        secure: !import.meta.dev,
        sameSite: "lax",
        maxAge: 60 * 10,
        path: "/",
    });

    return sendRedirect(event, "/api/auth/google");
});
