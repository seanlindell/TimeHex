<template>
	<div class="w-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 md:py-16">
		<div class="grid gap-x-16 gap-y-6 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)] items-end">
			<h1 class="display text-5xl sm:text-6xl lg:text-7xl text-highlighted text-balance">One plan, every feature</h1>
			<p class="text-lg text-pretty">
				TimeHex is a web app for tracking your time against goals you set. The hosted plan is a yearly subscription
				to use it at {{ legalDetails.domain }}.
			</p>
		</div>

		<section aria-labelledby="pricing-plan" class="mt-10 md:mt-14 rounded-3xl border-4 border-primary overflow-hidden grid lg:grid-cols-2">
			<div class="p-6 sm:p-10 space-y-6 bg-primary/8">
				<h2 id="pricing-plan" class="display text-2xl text-highlighted">TimeHex hosted</h2>
				<div>
					<p class="text-highlighted">
						<span class="display text-7xl md:text-8xl">{{ hostedPlan.price }}</span>
						<span class="text-xl font-semibold"> per {{ hostedPlan.period }}</span>
					</p>
					<p class="mt-2 text-muted">
						US dollars, billed once a {{ hostedPlan.period }}. About {{ hostedPlan.perMonth }} a month.
					</p>
				</div>
				<p class="font-semibold text-highlighted">30-day money-back guarantee on every payment.</p>
			</div>
			<div class="p-6 sm:p-10 flex flex-col gap-8">
				<ul class="space-y-3">
					<li v-for="item in included" :key="item" class="flex gap-3">
						<Icon name="i-lucide-check" class="text-xl text-primary shrink-0 mt-0.5" aria-hidden="true" />{{ item }}
					</li>
				</ul>
				<div class="mt-auto space-y-4 border-t border-default pt-6">
					<p>
						<strong class="text-highlighted">Subscriptions aren't open yet.</strong> You can't buy the plan today, and creating an account
						doesn't ask for a card.
					</p>
					<PublicSignupCta />
				</div>
			</div>
		</section>

		<section aria-labelledby="pricing-questions" class="mt-16 md:mt-24 grid gap-x-16 gap-y-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
			<h2 id="pricing-questions" class="display text-3xl md:text-4xl text-highlighted text-balance">How payment works</h2>
			<div class="grid gap-x-10 gap-y-8 sm:grid-cols-2">
			<div class="space-y-2">
				<h3 class="text-lg font-bold text-highlighted">Who charges me?</h3>
				<p>
					Our order process is conducted by our online reseller Paddle.com, the Merchant of Record for all our
					orders. The price, the billing period and any taxes are shown at checkout before you pay.
				</p>
			</div>
			<div class="space-y-2">
				<h3 class="text-lg font-bold text-highlighted">Does it renew?</h3>
				<p>
					Yes, every {{ hostedPlan.period }} until you cancel. You can cancel at any time, and cancelling stops the
					next renewal.
				</p>
			</div>
			<div class="space-y-2">
				<h3 class="text-lg font-bold text-highlighted">Can I get my money back?</h3>
				<p>
					Yes. Ask within 30 days of a payment and you get a full refund of that payment, renewals included. You
					don't need to give a reason. See the <NuxtLink to="/refund" :class="linkClass">Refund Policy</NuxtLink>.
				</p>
			</div>
			<div class="space-y-2">
				<h3 class="text-lg font-bold text-highlighted">Can I take my data with me?</h3>
				<p>Yes. Settings has a download of everything in your account, as JSON or CSV.</p>
			</div>
			<div class="space-y-2">
				<h3 class="text-lg font-bold text-highlighted">Can I host it myself?</h3>
				<p>
					TimeHex is built to run on your own server too, but the source code isn't public yet. The hosted plan is
					for people who would rather not look after a server: we take care of updates and backups.
				</p>
			</div>
			<div class="space-y-2">
				<h3 class="text-lg font-bold text-highlighted">Something else?</h3>
				<p>
					Email <a :href="`mailto:${legalDetails.supportEmail}`" :class="linkClass">{{ legalDetails.supportEmail }}</a>.
					The <NuxtLink to="/terms" :class="linkClass">Terms of Service</NuxtLink> cover the rest.
				</p>
			</div>
			</div>
		</section>
	</div>
</template>

<script setup lang="ts">
// Public, and open to a signed-in user too, so there is no guest middleware.
// Paddle's domain review reads this page (#123): the payment answers restate
// /terms and /refund and have to change with them. There is no checkout to link
// to until #133, which replaces the "aren't open yet" note. A 404 while the
// marketing pages are off.
definePageMeta({
	layout: "public",
	validate: () => useMarketingPages(),
});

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

const linkClass = "underline underline-offset-2 text-primary wrap-anywhere rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary";
</script>
