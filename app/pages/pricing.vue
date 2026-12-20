<template>
	<div class="w-full max-w-3xl mx-auto px-4 sm:px-6 py-12 md:py-16 space-y-12">
		<div class="space-y-4">
			<h1 class="text-4xl md:text-5xl font-bold text-balance">One plan, every feature</h1>
			<p class="text-lg">
				TimeHex is a web app for tracking your time against goals you set. The hosted plan is a yearly subscription
				to use it at {{ legalDetails.domain }}.
			</p>
		</div>

		<section aria-labelledby="pricing-plan" class="rounded-xl border-4 border-primary p-5 sm:p-8 space-y-6">
			<h2 id="pricing-plan" class="text-2xl font-bold">TimeHex hosted</h2>
			<div>
				<p>
					<span class="text-5xl font-bold">{{ hostedPlan.price }}</span>
					<span class="text-xl"> per {{ hostedPlan.period }}</span>
				</p>
				<p class="text-muted">
					US dollars, billed once a {{ hostedPlan.period }}. About {{ hostedPlan.perMonth }} a month.
				</p>
			</div>
			<ul class="list-disc pl-5 space-y-2">
				<li v-for="item in included" :key="item">{{ item }}</li>
			</ul>
			<p class="font-semibold">30-day money-back guarantee on every payment.</p>
			<div class="space-y-4 border-t border-default pt-6">
				<p v-if="billing.CheckoutOpen && loggedIn">Subscribe from your account settings. Payment is handled by Paddle.</p>
				<p v-else-if="billing.CheckoutOpen">
					Create an account, then subscribe from its settings. Creating an account doesn't ask for a card.
				</p>
				<p v-else>
					<strong>Subscriptions aren't open yet.</strong> You can't buy the plan today, and creating an account
					doesn't ask for a card.
				</p>
				<PublicSignupCta>
					<UButton v-if="billing.CheckoutOpen && loggedIn" to="/settings#subscription" size="xl" color="neutral" variant="outline">
						Go to subscription settings
					</UButton>
				</PublicSignupCta>
			</div>
		</section>

		<section aria-labelledby="pricing-questions" class="space-y-6">
			<h2 id="pricing-questions" class="text-3xl font-bold">How payment works</h2>
			<div class="space-y-2">
				<h3 class="text-lg font-semibold">Who charges me?</h3>
				<p>
					Our order process is conducted by our online reseller Paddle.com, the Merchant of Record for all our
					orders. The price, the billing period and any taxes are shown at checkout before you pay.
				</p>
			</div>
			<div class="space-y-2">
				<h3 class="text-lg font-semibold">Does it renew?</h3>
				<p>
					Yes, every {{ hostedPlan.period }} until you cancel. You can cancel at any time, and cancelling stops the
					next renewal.
				</p>
			</div>
			<div class="space-y-2">
				<h3 class="text-lg font-semibold">Can I get my money back?</h3>
				<p>
					Yes. Ask within 30 days of a payment and you get a full refund of that payment, renewals included. You
					don't need to give a reason. See the <NuxtLink to="/refund" :class="linkClass">Refund Policy</NuxtLink>.
				</p>
			</div>
			<div class="space-y-2">
				<h3 class="text-lg font-semibold">Can I take my data with me?</h3>
				<p>Yes. Settings has a download of everything in your account, as JSON or CSV.</p>
			</div>
			<div class="space-y-2">
				<h3 class="text-lg font-semibold">Can I host it myself?</h3>
				<p>
					TimeHex is built to run on your own server too, but the source code isn't public yet. The hosted plan is
					for people who would rather not look after a server: we take care of updates and backups.
				</p>
			</div>
			<div class="space-y-2">
				<h3 class="text-lg font-semibold">Something else?</h3>
				<p>
					Email <a :href="`mailto:${legalDetails.supportEmail}`" :class="linkClass">{{ legalDetails.supportEmail }}</a>.
					The <NuxtLink to="/terms" :class="linkClass">Terms of Service</NuxtLink> cover the rest.
				</p>
			</div>
		</section>
	</div>
</template>

<script setup lang="ts">
// Public, and open to a signed-in user too, so there is no guest middleware.
// Paddle's domain review reads this page (#123): the payment answers restate
// /terms and /refund and have to change with them. Whether subscriptions are
// open depends on the instance (#133): only one with Paddle's checkout
// configured says so.
definePageMeta({
	layout: "public",
});

const { billing } = useBillingConfig();
const { loggedIn } = useUserSession();

useSeoMeta({
	title: "Pricing · TimeHex",
	description: `The hosted TimeHex plan costs ${hostedPlan.price} per ${hostedPlan.period}, with every feature and a 30-day money-back guarantee.`,
});

const included = [
	"Timers, entries, tags, goals and reports",
	"Toggl import, and export of all your data as JSON or CSV",
	"API access with your own keys",
	"The iOS app, once it is on the App Store",
	"Email support",
];

const linkClass = "underline underline-offset-2 text-primary wrap-anywhere rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary";
</script>
