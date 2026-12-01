import type { H3Event } from "h3";

const COOKIE = "oauth_signup_timezone";
const OPTIONS = {
    google: { path: "/api/auth/google", sameSite: "lax", secure: !import.meta.dev },
    apple: { path: "/api/auth/appleweb", sameSite: "none", secure: true },
} as const;
type Provider = keyof typeof OPTIONS;

// This carries a signup preference only. nuxt-auth-utils owns OAuth state.
export function stashOAuthSignupTimezone(event: H3Event, provider: Provider) {
    const timezone = getQuery(event).timezone;
    const options = OPTIONS[provider];
    if (timezone === undefined) {
        deleteCookie(event, COOKIE, options);
        return;
    }

    // Bound the cookie value. The account service validates it against the
    // catalog if the callback actually needs to create an account.
    const value = typeof timezone === "string" && timezone.length <= 100 ? timezone : "?";
    setCookie(event, COOKIE, value, { ...options, httpOnly: true, maxAge: 600 });
}

export function takeOAuthSignupTimezone(event: H3Event, provider: Provider): string | undefined {
    const timezone = getCookie(event, COOKIE);
    deleteCookie(event, COOKIE, OPTIONS[provider]);
    return timezone;
}
