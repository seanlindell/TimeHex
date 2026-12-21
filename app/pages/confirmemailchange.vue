<template>
	<div class="flex min-h-full flex-col justify-center px-6 py-12 lg:px-8">
		<div class="text-center">
			<h1 class="md:text-8xl text-6xl font-bold mb-4"><span class="text-primary">Time</span>Hex</h1>
		</div>
		<div class="mt-10 sm:mx-auto sm:w-full sm:max-w-md">
			<UCard>
				<div class="flex justify-center gap-3 mt-3">
					<UIcon name="i-lucide-mail-check" size="48" aria-hidden="true" />
				</div>
				<div class="flex justify-center gap-3 mb-6">
					<h2 class="text-4xl font-bold text-center">Confirm New Email</h2>
				</div>
				<div v-if="!token" role="alert">
					<UAlert title="Invalid link" icon="i-lucide-triangle-alert" description="This confirmation link is missing its token. Make sure you copied the full link from the email." color="error" variant="subtle" />
				</div>
				<div v-else-if="outcome !== null" role="alert">
					<UAlert
						:title="outcome.Success ? 'Email changed' : 'Couldn\'t change email'"
						:icon="outcome.Success ? 'i-lucide-circle-check' : 'i-lucide-triangle-alert'"
						:description="outcome.Success ? 'Your TimeHex account now uses this address, and it is verified.' : outcome.Message"
						:color="outcome.Success ? 'success' : 'error'"
						variant="subtle"
					/>
				</div>
				<!-- A button, not on load: a mail scanner that opens the link must
				     not be able to confirm a change to a mistyped address (#319). -->
				<form v-else method="post" class="flex flex-col gap-4" @submit.prevent="confirm">
					<p>Confirm that this address is yours to make it the email of your TimeHex account. Until you do, the account keeps its current address.</p>
					<UButton size="xl" block class="cursor-pointer" :loading="submitting" type="submit">Confirm Email Change</UButton>
				</form>
				<div class="mt-6 text-center">
					<ULink to="/login" class="text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary">Go to sign in</ULink>
				</div>
			</UCard>
		</div>
	</div>
</template>

<script setup lang="ts">
import type { IActionResult } from "~~/shared/types/view/interfaces/IActionResult";

definePageMeta({
	layout: "auth"
});

useHead({ title: "Confirm Email Change" });

const route = useRoute();
const rawToken = route.query.token;
const token = typeof rawToken === "string" ? rawToken.trim() : "";

const submitting = ref(false);
const outcome = ref<IActionResult<null> | null>(null);

const { run } = useApi();

async function confirm() {
	const response = await run(
		() => $fetch<IActionResult<null>>("/api/email/confirmEmailChange", {
			method: "POST",
			body: { token },
		}),
		{ pending: submitting, errorTitle: "Couldn't confirm email change" }
	);
	if (response) outcome.value = response;
}
</script>
