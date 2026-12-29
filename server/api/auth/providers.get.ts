import type { AuthProvidersView } from "~~/shared/types/view/AuthProvidersView";

defineRouteMeta({
	openAPI: {
		summary: "Get the optional integrations this server has configured",
		security: [],
		responses: {
			200: {
				description: "OK",
				content: {
					"application/json": {
						schema: {
							type: "object",
							required: [
								"Google",
								"Apple",
								"Email",
								"Turnstile",
								"ApplePush",
							],
							properties: {
								Google: {
									type: "boolean",
								},
								Apple: {
									type: "boolean",
								},
								Email: {
									type: "boolean",
								},
								Turnstile: {
									type: "boolean",
								},
								ApplePush: {
									type: "boolean",
								},
							},
						},
					},
				},
			},
		},
	},
});

// Public capability check, mirroring /api/auth/signup (GET): it tells the web
// client which optional integrations this instance actually has configured, so
// it can hide the sign-in buttons and email-dependent flows that could only
// fail. The endpoints themselves stay authoritative.
export default defineEventHandler((event): AuthProvidersView => ({
	Google: isGoogleOAuthConfigured(),
	Apple: isAppleWebOAuthConfigured(),
	Email: isEmailDeliveryConfigured(),
	Turnstile: isTurnstileConfigured(event),
	ApplePush: isApnsConfigured(),
}));
