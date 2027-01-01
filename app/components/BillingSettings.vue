<template>
	<!-- The wrapper is what the page scrolls to; SettingsSection carries the id the nav links to. -->
	<div v-if="billing.Enabled" ref="section" class="panel scroll-mt-24 short:scroll-mt-2">
		<SettingsSection id="subscription" title="Subscription">
			<div v-if="confirming" role="status" class="text-sm text-primary">
				{{ confirmationText }}
			</div>

			<div v-if="loadFailed" role="alert" class="flex flex-wrap items-center gap-3 text-sm text-error">
				Couldn't load your subscription.
				<UButton size="sm" color="neutral" variant="outline" class="cursor-pointer" @click="load">Try again</UButton>
			</div>

			<template v-else-if="subscription">
				<div v-if="subscription.Complimentary" class="max-w-lg">
					<p class="text-xl font-semibold">Complimentary plan</p>
					<p class="text-sm">
						{{ subscription.ComplimentaryUntil === null
							? "Your account has the full plan for free."
							: `Your account has the full plan for free until ${formatDate(subscription.ComplimentaryUntil)}.` }}
					</p>
				</div>
				<div v-if="!subscription.Complimentary || subscription.Status !== null" class="max-w-lg">
					<p class="text-xl font-semibold" :class="{ 'text-warning': summary.Warning }">{{ summary.Label }}</p>
					<p class="text-sm">{{ summary.Detail }}</p>
				</div>

				<div v-if="actionError !== null" role="alert">
					<UAlert title="Subscription Error" icon="i-lucide-triangle-alert" :description="actionError" color="error" variant="subtle" />
				</div>

				<div v-if="canSubscribe" class="space-y-2">
					<!-- The price stays behind the marketing-pages switch, like /pricing (#354). -->
					<p v-if="marketingPages" class="text-sm max-w-lg">
						{{ hostedPlan.price }} per {{ hostedPlan.period }}, with every feature and a 30-day money-back guarantee.
						Any taxes are shown at checkout before you pay.
					</p>
					<p v-else class="text-sm max-w-lg">
						Every feature, with a 30-day money-back guarantee. The price and any taxes are shown at checkout before you pay.
					</p>
					<UButton size="lg" class="cursor-pointer" :loading="opening" @click="subscribe">Subscribe</UButton>
				</div>

				<div v-if="billing.PortalOpen && (subscription.Status !== null || subscribedElsewhere)" class="space-y-2">
					<p class="text-sm max-w-lg">
						Payment methods, invoices and cancellation are in Paddle's customer portal.
					</p>
					<UButton size="lg" color="neutral" variant="outline" class="cursor-pointer" :loading="opening" @click="openPortal">
						Manage Subscription
					</UButton>
				</div>
			</template>
		</SettingsSection>
	</div>
</template>

<script lang="ts" setup>
import type { CheckoutView } from "~~/shared/types/view/CheckoutView";
import type { SubscriptionView } from "~~/shared/types/view/SubscriptionView";
import type { IActionResult } from "~~/shared/types/view/interfaces/IActionResult";

// The account's hosted plan (#133). Draws nothing on an instance with billing
// off. Paying happens on /checkout and everything after that in Paddle's portal.

const { billing } = useBillingConfig();
const marketingPages = useMarketingPages();
const { run } = useApi();
const route = useRoute();

const subscription = ref<SubscriptionView | null>(null);
const loadFailed = ref(false);
const opening = ref(false);
const actionError = ref<string | null>(null);
// Paddle has a subscription this account has no record of (yet).
const subscribedElsewhere = ref(false);
const section = useTemplateRef<HTMLElement>("section");

const formatDate = (instant: number) => new Date(instant).toLocaleDateString(undefined, { dateStyle: "long" });
const summary = computed(() => subscriptionSummary(subscription.value!, Date.now(), formatDate));

const canSubscribe = computed(() => {
	const current = subscription.value;
	return billing.value.CheckoutOpen
		&& current !== null
		&& (current.Status === null || current.Status === "canceled")
		&& !(current.Complimentary && current.ComplimentaryUntil === null)
		&& !confirming.value;
});

async function fetchSubscription() {
	subscription.value = await $fetch<SubscriptionView>("/api/billing/subscription");
	loadFailed.value = false;
}

async function load() {
	try {
		await fetchSubscription();
	} catch {
		loadFailed.value = true;
	}
}

// Paddle sends the customer back here the moment the payment is made, and the
// webhook that records the subscription follows some seconds later.
const CONFIRM_ATTEMPTS = 20;
const CONFIRM_INTERVAL_MS = 2000;
const attempts = ref(0);
const confirming = ref(route.query.checkout === "complete");
const confirmed = computed(() => {
	const status = subscription.value?.Status;
	return status === "active" || status === "trialing";
});
const confirmationText = computed(() => {
	if (confirmed.value) return "Thank you. Your subscription is set up.";
	return attempts.value < CONFIRM_ATTEMPTS
		? "Thank you. Waiting for Paddle to confirm your subscription…"
		: "Paddle hasn't confirmed your subscription yet. It can take a few minutes: reload this page to check.";
});

let timer: ReturnType<typeof setTimeout> | undefined;

async function waitForConfirmation() {
	if (confirmed.value || attempts.value >= CONFIRM_ATTEMPTS) return;
	attempts.value++;
	// One failed poll is not worth a message; the next one may work.
	await fetchSubscription().catch(() => undefined);
	if (!unmounted) timer = setTimeout(waitForConfirmation, CONFIRM_INTERVAL_MS);
}

let unmounted = false;
onBeforeUnmount(() => {
	unmounted = true;
	clearTimeout(timer);
});

// The section appears only once the settings have loaded, after the browser
// looked for the #subscription in the address, so it is scrolled to here.
watch(section, (element) => {
	if (element && (confirming.value || route.hash === "#subscription")) element.scrollIntoView();
}, { once: true, flush: "post" });

watch(() => billing.value.Enabled, async (enabled) => {
	if (!enabled) return;
	await load();
	if (confirming.value && !unmounted) timer = setTimeout(waitForConfirmation, CONFIRM_INTERVAL_MS);
}, { immediate: true });

async function subscribe() {
	actionError.value = null;
	const response = await run(
		() => $fetch<IActionResult<CheckoutView | null>>("/api/billing/checkout", { method: "POST" }),
		{ pending: opening, errorTitle: "Couldn't open the checkout" },
	);
	if (!response) return;
	if (!response.ResponseObject?.TransactionId) {
		actionError.value = response.Message;
		subscribedElsewhere.value = response.ResponseObject?.Refusal === "already_subscribed";
		return;
	}
	// A full page load, so that Paddle's script only ever runs on /checkout.
	await navigateTo(
		`${useRuntimeConfig().app.baseURL}checkout?_ptxn=${encodeURIComponent(response.ResponseObject.TransactionId)}`,
		{ external: true },
	);
}

async function openPortal() {
	actionError.value = null;
	const response = await run(
		() => $fetch<IActionResult<{ Url: string } | null>>("/api/billing/portal", { method: "POST" }),
		{ pending: opening, errorTitle: "Couldn't open the customer portal" },
	);
	if (!response) return;
	if (!response.Success || !response.ResponseObject) {
		actionError.value = response.Message;
		return;
	}
	await navigateTo(response.ResponseObject.Url, { external: true });
}
</script>
