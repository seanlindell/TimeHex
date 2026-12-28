import { assertAccountActive } from "~/utils/authorizeRequest";
import { withServerBaseUrl } from "~~/server/utils/appBaseUrl";

// Starts a Google account-link flow from a same-site, authenticated request.
// nuxt-auth-utils validates OAuth CSRF state. Our cookies record link intent
// and bind that intent to the authenticated account via a signed token.
//
// Session-only, so like `auth/applelink` and `user/newApiKey` it bypasses
// `authorizeRequest` and applies the suspension gate itself.
export default defineEventHandler(async (event) => {
    const session = await requireUserSession(event);
    await assertAccountActive(event, session);
    const { user } = session;

    if (!isGoogleOAuthConfigured()) {
        return sendRedirect(event, withServerBaseUrl(event, "/settings?autherror=google_not_configured"));
    }

    const appleAuthService = resolve(event, "appleAuthService");
    const linkUserToken = await appleAuthService.createLinkToken(user.id);
    if (linkUserToken == null) {
        return sendRedirect(event, withServerBaseUrl(event, "/settings?autherror=google_link_failed"));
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

    return sendRedirect(event, withServerBaseUrl(event, "/api/auth/google"));
});
