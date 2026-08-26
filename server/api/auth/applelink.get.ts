import { assertAccountNotSuspended } from "~/utils/authorizeRequest";

// Starts linking Sign in with Apple to the logged-in account from the web
// settings page. Apple's callback is a cross-site form_post, on which the
// SameSite=Lax session cookie is not sent — so this endpoint (reached
// same-site, where the session IS available) stashes a short-lived signed
// token in a SameSite=None cookie that survives the callback, then hands off
// to the normal /api/auth/appleweb flow.
// Session-only, so like `user/newApiKey` it bypasses `authorizeRequest` and
// applies the suspension gate itself.
export default defineEventHandler(async (event) => {
	const { user } = await requireUserSession(event);
	await assertAccountNotSuspended(event, user.id);

	const appleAuthService = event.context.container.resolve("appleAuthService");
	const linkToken = await appleAuthService.createLinkToken(user.id);

	if (linkToken == null) {
		return sendRedirect(event, "/settings?autherror=Apple sign-in is not configured");
	}

	setCookie(event, "apple_link", linkToken, {
		httpOnly: true,
		secure: true,
		sameSite: "none",
		maxAge: 60 * 10,
		path: "/api/auth/appleweb",
	});

	return sendRedirect(event, "/api/auth/appleweb");
});
