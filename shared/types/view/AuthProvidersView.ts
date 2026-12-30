/**
 * Which optional integrations this instance has configured. Unlike
 * LoginMethodsView (what a given user has linked), this is server-wide and
 * available to signed-out clients.
 */
export type AuthProvidersView = {
    /** Google OAuth credentials are set, so "Sign in with Google" can work. */
    Google: boolean;
    /** /connect can hand an approval back to a native app. */
    NativeConnect: boolean;
    /** The web Sign in with Apple values are all set. */
    Apple: boolean;
    /** Transactional email is configured, so verification/reset emails send. */
    Email: boolean;
    /** Both Turnstile keys are set, so the CAPTCHA widget is rendered and verified. */
    Turnstile: boolean;
};
