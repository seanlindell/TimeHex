import type { AuthProvidersView } from "~~/shared/types/view/AuthProvidersView";

/**
 * Which optional integrations this instance has configured, from
 * /api/auth/providers. Used to hide sign-in buttons, the CAPTCHA widget and
 * the email-dependent flows that could only fail on a self-hosted instance
 * that never set them up. The endpoints stay authoritative.
 *
 * Everything defaults to `false` until the request resolves, so a control is
 * never shown and then pulled away. A failed request is not worth a toast:
 * the optional extras just stay hidden.
 */
export function useAuthProviders() {
	const { data: providers } = useFetch<AuthProvidersView>("/api/auth/providers", {
		key: "auth-providers",
		default: (): AuthProvidersView => ({
			Google: false,
			NativeConnect: false,
			Apple: false,
			Email: false,
			Turnstile: false,
		}),
	});

	return { providers };
}
