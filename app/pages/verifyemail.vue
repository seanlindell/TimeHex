<template>
	<AuthCard title="Verify Your Email">
		<div role="status">
			<p v-if="!outcome" class="text-muted">Checking your link…</p>
			<UAlert
				v-else
				:title="outcome.verified ? 'Email verified' : 'Couldn\'t verify email'"
				:icon="outcome.verified ? 'i-lucide-circle-check' : 'i-lucide-triangle-alert'"
				:description="outcome.message"
				:color="outcome.verified ? 'success' : 'error'"
				variant="subtle"
			/>
		</div>
		<UButton v-if="outcome" size="xl" block class="mt-5" :to="loggedIn ? '/dashboard' : '/login'">{{ loggedIn ? "Go to dashboard" : "Go to sign in" }}</UButton>
	</AuthCard>
</template>

<script setup lang="ts">
import type { IActionResult } from "~~/shared/types/view/interfaces/IActionResult";

definePageMeta({
	layout: "auth"
});

useHead({ title: "Verify Email" });

const outcome = ref<{ verified: boolean; message: string } | null>(null);
const route = useRoute();

const { run } = useApi();
const { loggedIn } = useUserSession();

onMounted(async () => {
	const rawToken = route.query.token;
	const token = typeof rawToken === "string" ? rawToken.trim() : "";

	if (!token) {
		outcome.value = { verified: false, message: "This link is missing its token. Make sure you copied the full link from the email." };
		return;
	}

	const response = await run(
		() => $fetch<IActionResult<null>>("/api/email/completeVerification", {
			query: { token },
		}),
		{ errorTitle: "Couldn't verify email" }
	);

	if (!response) {
		outcome.value = { verified: false, message: "Something went wrong while checking the link. Open it again in a moment." };
	}
	else if (response.Success) {
		outcome.value = {
			verified: true,
			message: response.Message === "This email is already verified" ? "This email is already verified." : "Your email has been verified.",
		};
	}
	else {
		outcome.value = { verified: false, message: response.Message };
	}
});
</script>
