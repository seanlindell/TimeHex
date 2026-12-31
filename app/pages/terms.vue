<template>
	<LegalPage title="Terms of Service">
		<p>
			These terms govern your use of the hosted TimeHex service at {{ legalDetails.domain }}, including its website,
			its API, and the TimeHex iOS and Android apps (together, "the service"). TimeHex is operated by {{ legalDetails.operator }}
			("we", "us"). By creating an account or using the service, you agree to these terms. If you do not agree, do
			not use the service.
		</p>

		<section aria-labelledby="terms-software" class="space-y-4">
			<h2 id="terms-software">The software and the hosted service</h2>
			<p>
				The TimeHex source code is published under the Apache License 2.0. That license covers the code, and it
				governs what you may do with the code if you run it yourself. It does not cover the hosted service. These
				terms do. If you run your own copy of TimeHex, these terms do not apply to it, and whoever runs that copy
				is responsible for it.
			</p>
		</section>

		<section aria-labelledby="terms-account" class="space-y-4">
			<h2 id="terms-account">Your account</h2>
			<ul>
				<li>You must give a working email address and keep your sign-in details and API keys secret.</li>
				<li>You are responsible for everything done through your account and its API keys.</li>
				<li>You must be at least 13 years old, or older where the law where you live requires it.</li>
				<li>You can delete your account at any time from the Settings page.</li>
			</ul>
		</section>

		<section aria-labelledby="terms-data" class="space-y-4">
			<h2 id="terms-data">Your data</h2>
			<p>
				The time entries, buckets, tags, goals and other content you put into TimeHex belong to you. You give us
				permission to store, process and display that content only to run the service for you. We do not sell it
				and we do not use it for advertising. The <NuxtLink :to="legalLink('/privacy')">Privacy Policy</NuxtLink> explains what
				we collect and how long we keep it.
			</p>
		</section>

		<section aria-labelledby="terms-use" class="space-y-4">
			<h2 id="terms-use">Acceptable use</h2>
			<p>You agree not to:</p>
			<ul>
				<li>break the law, or use the service to harm anyone;</li>
				<li>try to get into another person's account or data;</li>
				<li>probe, scan or attack the service, or get around its rate limits or security measures;</li>
				<li>send traffic that puts an unreasonable load on the service;</li>
				<li>resell access to the hosted service without our written permission.</li>
			</ul>
			<p>
				We may suspend or close an account that breaks these rules. Where we can, we will tell you why.
			</p>
		</section>

		<section aria-labelledby="terms-payment" class="space-y-4">
			<h2 id="terms-payment">Paid plans and payment</h2>
			<p>
				Our order process is conducted by our online reseller Paddle.com. Paddle.com is the Merchant of Record for
				all our orders. Paddle provides all customer service inquiries and handles returns. The price, the billing
				period and any taxes are shown at checkout before you pay. A subscription renews at the end of each billing
				period until you cancel it, and cancelling stops the next renewal.
			</p>
			<p>
				Every payment is covered by our <NuxtLink :to="legalLink('/refund')">30-day money-back guarantee</NuxtLink>.
			</p>
		</section>

		<section aria-labelledby="terms-availability" class="space-y-4">
			<h2 id="terms-availability">Availability</h2>
			<p>
				We work to keep the service running, but we do not guarantee that it will be available at any particular
				time, or without interruption, delay or error. The service may be unavailable for maintenance, because of
				failures at our providers, or for other reasons. We may change, add or remove features. Keep your own copy
				of anything you cannot afford to lose; the API lets you read all of your data at any time.
			</p>
		</section>

		<section aria-labelledby="terms-warranty" class="space-y-4">
			<h2 id="terms-warranty">No warranty</h2>
			<p>
				The service is provided "as is" and "as available", without warranties of any kind, whether express or
				implied, including any implied warranties of merchantability, fitness for a particular purpose, title and
				non-infringement. We do not warrant that the service will meet your requirements, that it will be
				uninterrupted, secure or free of errors, or that any data will be accurate or preserved. Some jurisdictions
				do not allow some of these exclusions, so some of them may not apply to you.
			</p>
		</section>

		<section aria-labelledby="terms-liability" class="space-y-4">
			<h2 id="terms-liability">Limitation of liability</h2>
			<p>
				To the fullest extent the law allows, our total liability to you for all claims arising out of or relating
				to the service or these terms is limited to the fees you paid us for the service in the 12 months before
				the event that gave rise to the claim.
			</p>
			<p>
				To the same extent, we are not liable for any indirect, incidental, special, consequential or punitive
				damages, or for any loss of profits, revenue, data or goodwill, even if we were told such damages were
				possible. Nothing in these terms limits liability that cannot be limited under the law that applies.
			</p>
		</section>

		<section aria-labelledby="terms-ending" class="space-y-4">
			<h2 id="terms-ending">Ending the agreement</h2>
			<p>
				You can stop using the service and delete your account at any time. We may stop providing the service to
				you if you break these terms, or stop providing the service altogether; if we shut the service down, we
				will tell account holders in advance by email so they can retrieve their data. The sections on your data,
				warranty and liability continue after the agreement ends.
			</p>
		</section>

		<section aria-labelledby="terms-changes" class="space-y-4">
			<h2 id="terms-changes">Changes to these terms</h2>
			<p>
				We may update these terms. The date at the top of this page shows when they last changed. If a change is
				significant, we will tell account holders by email before it takes effect. Continuing to use the service
				after a change takes effect means you accept the new terms.
			</p>
		</section>

		<section aria-labelledby="terms-contact" class="space-y-4">
			<h2 id="terms-contact">Contact</h2>
			<p>
				Questions about these terms go to
				<a :href="`mailto:${legalDetails.supportEmail}`">{{ legalDetails.supportEmail }}</a>. See the
				<NuxtLink :to="legalLink('/contact')">Contact page</NuxtLink> for other ways to reach us.
			</p>
		</section>
	</LegalPage>
</template>

<script lang="ts" setup>
// Public: no session and no "block-guest-route" middleware, so a signed-in
// user reads the same page. The operator's name and the support address come
// from `legalDetails` (app/utils/legal.ts).
definePageMeta({
	layout: "auth",
});

const { legalLink } = useLegalView();
</script>
