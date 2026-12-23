import { logServerError } from "~~/shared/server/errorLog";
import { authorizeRequestDetailed } from "~/utils/authorizeRequest";
import { withServerBaseUrl } from "~~/server/utils/appBaseUrl";
import { takeOAuthSignupTimezone } from "~~/server/utils/oauthSignupTimezone";
import { normalizeEmail } from "~~/shared/utils/email";

export default defineOAuthGoogleEventHandler({
  async onSuccess(event, { user }) {
    const timezone = takeOAuthSignupTimezone(event, "google");
    // `sub` is Google's stable identity. Email is used only as a verified
    // fallback for an existing, not-yet-linked account.
    const normalizedEmail = typeof user.email === "string" ? normalizeEmail(user.email) : "";
    if (typeof user.sub !== "string" || normalizedEmail.length === 0) {
      return sendRedirect(event, withServerBaseUrl(event, "/login?error=google_oauth_failed"));
    }

    const identity = {
      GoogleUserId: user.sub,
      Email: normalizedEmail,
      EmailVerified: user.email_verified === true,
      Username: typeof user.name === "string" && user.name.trim().length > 0
        ? user.name.trim()
        : normalizedEmail.split("@")[0]!,
    };

    const userService = resolve(event, "userService");
    // Linking requires a browser session, never an API key (SEC-3).
    const authorized = await authorizeRequestDetailed(event).catch(() => null);
    const currentLoggedInUser = authorized?.via === "session" ? authorized.user : null;
    const currentSessionVersion = authorized?.via === "session" ? authorized.sessionVersion ?? 0 : 0;
    // nuxt-auth-utils validates its own OAuth state before invoking onSuccess.
    // Our cookies identify intent, not the provider's independently generated
    // state. Any link artifact must stay on the link path, never sign in.
    const expectedLinkState = getCookie(event, "google_link_state") ?? null;
    const linkUserToken = getCookie(event, "google_link_user") ?? null;
    const expectedSigninState = getCookie(event, "google_signin_state") ?? null;
    const linkAttempt = expectedLinkState != null || linkUserToken != null;
    deleteCookie(event, "google_link_state", { path: "/" });
    deleteCookie(event, "google_link_user", { path: "/" });
    deleteCookie(event, "google_signin_state", { path: "/" });

    if (linkAttempt) {
      if (!expectedLinkState || !linkUserToken || expectedSigninState != null) {
        return sendRedirect(event, withServerBaseUrl(event, "/settings?autherror=google_link_expired"));
      }

      const appleAuthService = resolve(event, "appleAuthService");
      const linkUserId = linkUserToken == null
        ? null
        : await appleAuthService.verifyLinkToken(linkUserToken);
      if (currentLoggedInUser == null) {
        return sendRedirect(event, withServerBaseUrl(event, "/login?error=google_link_expired"));
      }
      if (linkUserId !== currentLoggedInUser.id) {
        return sendRedirect(event, withServerBaseUrl(event, "/settings?autherror=google_link_expired"));
      }

      const outcome = await userService.tryLinkGoogleAccount(linkUserId, identity, currentSessionVersion);

      // Do not replace the active session during linking. In particular, the
      // provider email may belong to a different local account.
      return outcome === "linked"
        ? sendRedirect(event, withServerBaseUrl(event, "/settings"))
        : sendRedirect(event, withServerBaseUrl(event, "/settings?autherror=link_conflict"));
    }

    if (!expectedSigninState) {
      return currentLoggedInUser == null
        ? sendRedirect(event, withServerBaseUrl(event, "/login?error=google_oauth_failed"))
        : sendRedirect(event, withServerBaseUrl(event, "/settings?autherror=google_link_expired"));
    }

    const loginOutcome = await userService.findOrCreateGoogleUser(
      identity,
      timezone,
      signupsEnabledByConfig(),
    );

    if (loginOutcome.Status === "signups_disabled") {
      return sendRedirect(event, withServerBaseUrl(event, "/login?error=signups_disabled"));
    }

    if (loginOutcome.Status === "identity_conflict") {
      return sendRedirect(event, withServerBaseUrl(event, "/login?error=google_oauth_failed"));
    }

    if (loginOutcome.Status === "unverified_account") {
      return sendRedirect(event, withServerBaseUrl(event, "/login?error=google_unverified_account"));
    }

    // Replaced, not merged into a session the browser still has (login.post.ts).
    await replaceUserSession(
      event,
      {
        user: {
          id: loginOutcome.UserId,
          email: loginOutcome.Email,
          username: loginOutcome.Username,
          emailVerified: loginOutcome.EmailVerified,
        },
        secure: {
          userId: loginOutcome.UserId,
        },
        loggedInAt: new Date(),
        // Only sign-in writes this (`authorizeRequestDetailed`); nothing else may refresh it.
        signedInAt: Date.now(),
        // The account's session version now; a password reset or change raises it and ends this session (#287).
        sessionVersion: loginOutcome.SessionVersion,
        // The lifetime below, so a later rewrite of the cookie can keep it.
        sessionMaxAge: 60 * 60 * 24 * 100,
        loggedIn: true,
      },
      {
        maxAge: 60 * 60 * 24 * 100,
      },
    );

    return sendRedirect(event, withServerBaseUrl(event, "/dashboard"));
  },

  async onError(event, error) {
    takeOAuthSignupTimezone(event, "google");
    deleteCookie(event, "google_link_state", { path: "/" });
    deleteCookie(event, "google_link_user", { path: "/" });
    deleteCookie(event, "google_signin_state", { path: "/" });
    logServerError("Google OAuth failed", error, event);
    return sendRedirect(event, withServerBaseUrl(event, "/login?error=google_oauth_failed"));
  },
});
