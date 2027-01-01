import type { BillingConfigView } from "~~/shared/types/view/BillingConfigView";

/**
 * What billing offers on this instance, from /api/billing/config. Everything
 * reads as off until the request resolves, and when it fails, so no page
 * claims that subscriptions are open on a server that can't sell one.
 */
export function useBillingConfig() {
	const { data: billing } = useFetch<BillingConfigView>("/api/billing/config", {
		key: "billing-config",
		default: (): BillingConfigView => ({
			Enabled: false,
			CheckoutOpen: false,
			PortalOpen: false,
			ClientToken: null,
			Sandbox: false,
		}),
	});

	return { billing };
}
