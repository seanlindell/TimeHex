<template>
	<div class="flex min-h-full flex-col justify-center px-6 py-12 lg:px-8">
		<div class="text-center">
			<h1 class="md:text-8xl text-6xl font-bold mb-4"><span class="text-primary">Time</span>Hex</h1>
		</div>
		<div class="mt-10 sm:mx-auto sm:w-full sm:max-w-md">
			<UCard>
				<div class="flex justify-center gap-3 mt-3">
					<UIcon name="i-lucide-mail-x" size="48" aria-hidden="true" />
				</div>
				<div class="flex justify-center gap-3 mb-6">
					<h2 class="text-4xl font-bold text-center">Cancel Email Change</h2>
				</div>
				<div v-if="!token" role="alert">
					<UAlert title="Invalid link" icon="i-lucide-triangle-alert" description="This cancel link is missing its token. Make sure you copied the full link from the email." color="error" variant="subtle" />
				</div>
				<div v-else-if="outcome !== null" role="alert">
					<UAlert
						:title="outcome.Success ? 'Email change cancelled' : 'Nothing to cancel'"
						:icon="outcome.Success ? 'i-lucide-circle-check' : 'i-lucide-triangle-alert'"
						:description="outcome.Success
							? 'Your account keeps its current address, and every browser signed in to it has been signed out. Sign in again and change your password.'
							: `${outcome.Message} If your address was changed without you, contact support.`"
						:color="outcome.Success ? 'success' : 'error'"
						variant="subtle"
					/>
				</div>
				<!-- A button, not on load: a mail scanner that opens the link must
				     not be able to sign the owner out (#319). -->
				<form v-else method="post" class="flex flex-col gap-4" @submit.prevent="cancelChange">
					<p>Someone asked to move your TimeHex account to another email address. If that wasn't you, cancel it here.</p>
					<p>Cancelling keeps your current address and signs out every browser signed in to your account, this one included.</p>
					<UButton size="xl" block color="error" class="cursor-pointer" :loading="submitting" type="submit">Cancel Email Change</UButton>
				</form>
				<div class="mt-6 flex justify-center gap-6">
					<ULink to="/login" class="text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary">Go to sign in</ULink>
					<ULink to="/contact" class="text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary">Contact support</ULink>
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

useHead({ title: "Cancel Email Change" });

const route = useRoute();
const rawToken = route.query.token;
const token = typeof rawToken === "string" ? rawToken.trim() : "";

const submitting = ref(false);
const outcome = ref<IActionResult<null> | null>(null);

const { run } = useApi();

async function cancelChange() {
	const response = await run(
		() => $fetch<IActionResult<null>>("/api/email/cancelEmailChange", {
			method: "POST",
			body: { token },
		}),
		{ pending: submitting, errorTitle: "Couldn't cancel email change" }
	);
	if (response) outcome.value = response;
}
</script>
