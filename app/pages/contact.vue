<template>
	<LegalPage title="Contact">
		<section aria-labelledby="contact-support" class="space-y-4">
			<h2 id="contact-support">Support</h2>
			<p>
				For help with your account, billing, refunds, privacy requests or anything else about TimeHex, email
				<a :href="`mailto:${legalDetails.supportEmail}`">{{ legalDetails.supportEmail }}</a>. Write from the address
				on your account if your question is about it, so we can find it.
			</p>
		</section>

		<section aria-labelledby="contact-billing" class="space-y-4">
			<h2 id="contact-billing">Payments</h2>
			<p>
				Payments are handled by Paddle, our reseller and Merchant of Record. You can also reach Paddle about a
				charge through the link in your receipt or at
				<a v-if="!isAppView" href="https://paddle.net" rel="noopener">paddle.net</a><template v-else>paddle.net</template>.
				See the <NuxtLink :to="legalLink('/refund')">Refund Policy</NuxtLink> for our 30-day money-back guarantee.
			</p>
		</section>

		<section aria-labelledby="contact-operator" class="space-y-4">
			<h2 id="contact-operator">Who runs TimeHex</h2>
			<p>TimeHex is operated by {{ legalDetails.operator }}.</p>
		</section>
	</LegalPage>
</template>

<script lang="ts" setup>
definePageMeta({
	layout: "auth",
});

const { isAppView, legalLink } = useLegalView();
</script>
