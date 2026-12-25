import type { H3Event } from "h3";
import { withServerBaseUrl } from "~~/server/utils/appBaseUrl";
import { resolveIANATimezone } from "~~/shared/utils/timezoneNames";

const COOKIE = "oauth_signup_timezone";
const OPTIONS = {
    google: { path: "/api/auth/google", sameSite: "lax", secure: !import.meta.dev },
    apple: { path: "/api/auth/appleweb", sameSite: "none", secure: true },
} as const;
type Provider = keyof typeof OPTIONS;

function cookieOptions(event: H3Event, provider: Provider) {
    const base = OPTIONS[provider];
    return { ...base, path: withServerBaseUrl(event, base.path) };
}

// This carries a signup preference only. nuxt-auth-utils owns OAuth state.
export function stashOAuthSignupTimezone(event: H3Event, provider: Provider) {
    const value = getQuery(event).timezone;
    const timezone = typeof value === "string" ? value.trim() : "";
    const options = cookieOptions(event, provider);
    if (timezone.length > 100 || resolveIANATimezone(timezone) == null) {
        deleteCookie(event, COOKIE, options);
        return;
    }

    setCookie(event, COOKIE, timezone, { ...options, httpOnly: true, maxAge: 600 });
}

export function takeOAuthSignupTimezone(event: H3Event, provider: Provider): string | undefined {
    const timezone = getCookie(event, COOKIE);
    deleteCookie(event, COOKIE, cookieOptions(event, provider));
    return timezone;
}
