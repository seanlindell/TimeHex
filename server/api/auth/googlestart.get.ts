// Starts a Google sign-in/sign-up flow with an OAuth state cookie. Requiring
// the same random value on the callback prevents an authorization code created
// in an attacker's browser from signing a victim into the attacker's account.
export default defineEventHandler(async (event) => {
    if (!isGoogleOAuthConfigured()) {
        return sendRedirect(event, "/login?error=google_oauth_failed");
    }

    const state = crypto.randomUUID();
    setCookie(event, "google_signin_state", state, {
        httpOnly: true,
        secure: !import.meta.dev,
        sameSite: "lax",
        maxAge: 60 * 10,
        path: "/",
    });

    return sendRedirect(event, `/api/auth/google?state=${encodeURIComponent(state)}`);
});
