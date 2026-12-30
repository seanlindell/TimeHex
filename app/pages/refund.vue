<template>
	<LegalPage title="Refund Policy">
		<section aria-labelledby="refund-guarantee" class="space-y-4">
			<h2 id="refund-guarantee">30-day money-back guarantee</h2>
			<p>
				If you ask for a refund within 30 days of a payment, you get a full refund of that payment. This applies to
				every payment, including renewals. You do not need to give a reason.
			</p>
		</section>

		<section aria-labelledby="refund-how" class="space-y-4">
			<h2 id="refund-how">How to ask for a refund</h2>
			<p>Either of these works:</p>
			<ul>
				<li>
					Email <a :href="`mailto:${legalDetails.supportEmail}`">{{ legalDetails.supportEmail }}</a> with the email
					address you used at checkout.
				</li>
				<li>
					Contact Paddle, our reseller and Merchant of Record, through the link in your receipt or at
					<a v-if="!isAppView" href="https://paddle.net" rel="noopener">paddle.net</a><template v-else>paddle.net</template>.
				</li>
			</ul>
			<p>The refund goes back to the payment method you paid with.</p>
		</section>

		<section aria-labelledby="refund-cancel" class="space-y-4">
			<h2 id="refund-cancel">Cancelling a subscription</h2>
			<p>
				You can cancel your subscription at any time, and it will not renew. Cancelling and asking for a refund are
				separate: to get your money back as well, ask for a refund as described above.
			</p>
		</section>
	</LegalPage>
</template>

<script lang="ts" setup>
// The guarantee is unconditional on purpose (#124): Paddle rejects a refund
// policy with any qualifier ("minus processing fees", "subject to usage
// review", exception clauses). Keep it that way when editing this page.
definePageMeta({
	layout: "auth",
});

const { isAppView } = useLegalView();
</script>
