import { assertAccountNotSuspended } from "~/utils/authorizeRequest";

// Starts a Google account-link flow from a same-site, authenticated request.
// nuxt-auth-utils validates OAuth CSRF state. Our cookies record link intent
// and bind that intent to the authenticated account via a signed token.
//
// Session-only, so like `auth/applelink` and `user/newApiKey` it bypasses
// `authorizeRequest` and applies the suspension gate itself.
export default defineEventHandler(async (event) => {
    const { user } = await requireUserSession(event);
    await assertAccountNotSuspended(event, user.id);

    if (!isGoogleOAuthConfigured()) {
        return sendRedirect(event, "/settings?autherror=Google sign-in is not configured");
    }

    const appleAuthService = event.context.container.resolve("appleAuthService");
    const linkUserToken = await appleAuthService.createLinkToken(user.id);
    if (linkUserToken == null) {
        return sendRedirect(event, "/settings?autherror=Google link could not be started");
    }

    deleteCookie(event, "google_signin_state", { path: "/" });
    const state = crypto.randomUUID();
    setCookie(event, "google_link_state", state, {
        httpOnly: true,
        secure: !import.meta.dev,
        sameSite: "lax",
        maxAge: 60 * 10,
        // The OAuth module permits an overridden redirect URL, so keep the
        // state available if an installation routes the callback elsewhere.
        path: "/",
    });
    setCookie(event, "google_link_user", linkUserToken, {
        httpOnly: true,
        secure: !import.meta.dev,
        sameSite: "lax",
        maxAge: 60 * 10,
        path: "/",
    });

    return sendRedirect(event, "/api/auth/google");
});
