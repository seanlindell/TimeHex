<template>
	<AuthCard title="Confirm New Email">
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
		<template #footer>
			<ULink to="/login" class="font-semibold text-primary hover:underline rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary">
				Go to sign in
			</ULink>
		</template>
	</AuthCard>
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
