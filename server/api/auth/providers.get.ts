import type { AuthProvidersView } from "~~/shared/types/view/AuthProvidersView";

// Public capability check, mirroring /api/auth/signup (GET): it tells the web
// client which optional integrations this instance actually has configured, so
// it can hide the sign-in buttons and email-dependent flows that could only
// fail. The endpoints themselves stay authoritative.
export default defineEventHandler((event): AuthProvidersView => ({
	Google: isGoogleOAuthConfigured(),
	Apple: isAppleWebOAuthConfigured(),
	Email: isEmailDeliveryConfigured(),
	Turnstile: isTurnstileConfigured(event),
}));
