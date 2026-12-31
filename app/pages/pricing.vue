<template>
	<div class="bg-(--th-shell) flex-1">
		<div class="border-b border-default bg-default">
			<div class="w-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 md:py-14 space-y-4">
				<h1 class="display text-4xl sm:text-5xl text-highlighted text-balance">
					One plan, every feature
				</h1>
				<p class="text-lg text-muted max-w-2xl leading-relaxed">
					TimeHex is a web app for tracking your time against goals you set. The hosted plan is a yearly subscription
					to use it at {{ legalDetails.domain }}.
				</p>
			</div>
		</div>

		<div class="w-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 md:py-14">
			<div class="grid gap-8 lg:grid-cols-12 items-start">
				<section
					aria-labelledby="pricing-plan"
					class="lg:col-span-5 lg:not-short:sticky lg:top-24 rounded-2xl border-3 border-primary bg-default overflow-hidden"
				>
					<div class="p-6 sm:p-7 space-y-3 bg-primary/8 border-b border-default">
						<h2 id="pricing-plan" class="display text-2xl text-highlighted">TimeHex hosted</h2>
						<div>
							<p class="flex items-baseline gap-1.5 text-highlighted">
								<span class="display text-6xl tabular-nums">{{ hostedPlan.price }}</span>{{ " " }}
								<span class="text-lg font-semibold text-muted">per {{ hostedPlan.period }}</span>
							</p>
							<p class="text-sm text-muted mt-1.5">
								US dollars, billed once a {{ hostedPlan.period }}. About {{ hostedPlan.perMonth }} a month.
							</p>
							<p v-if="billing.CheckoutOpen && loggedIn" class="text-sm leading-relaxed mt-3">
								Subscribe from your account settings. Payment is handled by Paddle.
							</p>
							<p v-else-if="billing.CheckoutOpen" class="text-sm leading-relaxed mt-3">
								Create an account, then subscribe from its settings. Creating an account doesn't ask for a card.
							</p>
							<p v-else class="text-sm leading-relaxed mt-3">
								<strong class="text-highlighted">Subscriptions aren't open yet.</strong> You can't buy the plan today, and creating an account
								doesn't ask for a card.
							</p>
						</div>
					</div>

					<div class="p-6 sm:p-7 space-y-6">
						<ul class="space-y-3 text-sm sm:text-base">
							<li v-for="item in included" :key="item" class="flex items-start gap-2.5">
								<Icon name="i-lucide-check" class="text-primary text-base shrink-0 mt-1" aria-hidden="true" />
								<span>{{ item }}</span>
							</li>
						</ul>

						<div class="flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl bg-(--th-shell) border border-default">
							<Icon name="i-lucide-shield-check" class="text-primary text-lg shrink-0" aria-hidden="true" />
							<p class="text-sm font-semibold text-highlighted">30-day money-back guarantee on every payment.</p>
						</div>

						<PublicSignupCta class="border-t border-default pt-5">
							<UButton v-if="billing.CheckoutOpen && loggedIn" to="/settings#subscription" size="xl" color="neutral" variant="outline">
								Go to subscription settings
							</UButton>
						</PublicSignupCta>
					</div>
				</section>

				<section aria-labelledby="pricing-questions" class="lg:col-span-7 panel p-6 sm:p-8 space-y-6">
					<h2 id="pricing-questions" class="display text-2xl sm:text-3xl text-highlighted">
						How payment works
					</h2>

					<div class="divide-y divide-default">
						<div class="py-4 first:pt-0 space-y-1.5">
							<h3 class="text-base sm:text-lg font-bold text-highlighted">Who charges me?</h3>
							<p class="text-sm sm:text-base leading-relaxed">
								Our order process is conducted by our online reseller Paddle.com, the Merchant of Record for all our
								orders. The price, the billing period and any taxes are shown at checkout before you pay.
							</p>
						</div>
						<div class="py-4 space-y-1.5">
							<h3 class="text-base sm:text-lg font-bold text-highlighted">Does it renew?</h3>
							<p class="text-sm sm:text-base leading-relaxed">
								Yes, every {{ hostedPlan.period }} until you cancel. You can cancel at any time, and cancelling stops the
								next renewal.
							</p>
						</div>
						<div class="py-4 space-y-1.5">
							<h3 class="text-base sm:text-lg font-bold text-highlighted">Can I get my money back?</h3>
							<p class="text-sm sm:text-base leading-relaxed">
								Yes. Ask within 30 days of a payment and you get a full refund of that payment, renewals included. You
								don't need to give a reason. See the <NuxtLink to="/refund" :class="linkClass">Refund Policy</NuxtLink>.
							</p>
						</div>
						<div class="py-4 space-y-1.5">
							<h3 class="text-base sm:text-lg font-bold text-highlighted">Can I take my data with me?</h3>
							<p class="text-sm sm:text-base leading-relaxed">
								Yes. Settings has a download of everything in your account, as JSON or CSV.
							</p>
						</div>
						<div class="py-4 space-y-1.5">
							<h3 class="text-base sm:text-lg font-bold text-highlighted">Can I host it myself?</h3>
							<p class="text-sm sm:text-base leading-relaxed">
								Yes. TimeHex is open source, and the
								<a :href="sourceCodeUrl" rel="noopener" :class="linkClass">source code is on GitHub</a>, with a guide to
								running it. The hosted plan is for people who would rather not look after a server: we take care of
								updates and backups.
							</p>
						</div>
						<div class="py-4 last:pb-0 space-y-1.5">
							<h3 class="text-base sm:text-lg font-bold text-highlighted">Something else?</h3>
							<p class="text-sm sm:text-base leading-relaxed">
								Email <a :href="`mailto:${legalDetails.supportEmail}`" :class="linkClass">{{ legalDetails.supportEmail }}</a>.
								The <NuxtLink to="/terms" :class="linkClass">Terms of Service</NuxtLink> cover the rest.
							</p>
						</div>
					</div>
				</section>
			</div>
		</div>
	</div>
</template>

<script setup lang="ts">
// Public, and open to a signed-in user too, so there is no guest middleware.
// Paddle's domain review reads this page (#123): the payment answers restate
// /terms and /refund and have to change with them. Whether subscriptions are
// open depends on the instance (#133): only one with Paddle's checkout
// configured says so. A 404 while the marketing pages are off.
definePageMeta({
	layout: "public",
	validate: () => useMarketingPages(),
});

const { billing } = useBillingConfig();
const { loggedIn } = useUserSession();

useSeoMeta({
	title: "Pricing",
	description: `The hosted TimeHex plan costs ${hostedPlan.price} per ${hostedPlan.period}, with every feature and a 30-day money-back guarantee.`,
});

const included = [
	"Timers, entries, tags, goals and reports",
	"Toggl import, and export of all your data as JSON or CSV",
	"API access with your own keys",
	"The iOS app, once it is on the App Store",
	"Email support",
];

const linkClass = "underline underline-offset-2 text-primary font-medium wrap-anywhere rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary";
</script>
