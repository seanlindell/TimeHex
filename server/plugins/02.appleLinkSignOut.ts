import {
	APPLE_LINK_COOKIE,
	APPLE_LINK_COOKIE_OPTIONS,
	APPLE_LINK_PENDING_COOKIE,
	APPLE_LINK_PENDING_COOKIE_OPTIONS,
	APPLE_SIGNIN_COOKIE,
	APPLE_SIGNIN_COOKIE_OPTIONS,
} from "~~/server/utils/appleLinkCookies";

// Signing out ends any Apple OAuth attempt this browser had in flight, so it
// cannot fire for whoever signs in next (SEC2-1). The cookies are path-scoped
// and so not sent here, but a delete with the same attributes still clears
// them. The finish step also checks the session, so this is belt and braces.
export default defineNitroPlugin(() => {
	sessionHooks.hook("clear", (_session, event) => {
		deleteCookie(event, APPLE_LINK_COOKIE, APPLE_LINK_COOKIE_OPTIONS);
		deleteCookie(event, APPLE_SIGNIN_COOKIE, APPLE_SIGNIN_COOKIE_OPTIONS);
		deleteCookie(event, APPLE_LINK_PENDING_COOKIE, APPLE_LINK_PENDING_COOKIE_OPTIONS);
	});
});
