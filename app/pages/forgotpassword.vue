<template>
	<AuthCard title="Forgot your password?" subtitle="We'll email you a link to set a new one.">
		<div v-if="!providers.Email" class="flex flex-col gap-4">
			<UAlert
				title="Password reset unavailable"
				icon="i-lucide-triangle-alert"
				description="This server has no email provider configured, so reset emails can't be sent. Ask its administrator to reset your password."
				color="warning"
				variant="subtle"
			/>
		</div>
		<form v-else class="flex flex-col gap-4" novalidate @submit.prevent="onSubmit">
			<UFormField label="Email" name="email" size="xl">
				<UInput v-model="email" class="w-full" type="email" autocomplete="email" />
			</UFormField>
			<div v-if="providers.Turnstile" class="flex justify-center">
				<NuxtTurnstile v-model="turnstileToken" />
			</div>
			<div v-if="forgotError !== null" role="alert">
				<UAlert title="Couldn't send the email" icon="i-lucide-triangle-alert" :description="forgotError ?? ''" color="error" variant="subtle" />
			</div>
			<UButton size="xl" block :loading="submitting" type="submit">Send reset email</UButton>
		</form>
		<template #footer>
			<ULink class="text-primary font-medium hover:underline underline-offset-2" to="/login">Back to log in</ULink>
		</template>
	</AuthCard>
</template>

<script setup lang="ts">
import type { IActionResult } from "~~/shared/types/view/interfaces/IActionResult";

definePageMeta({
	layout: "auth"
});

const forgotError = ref<string | null>(null);
const turnstileToken = ref("");

// Without an email provider there is no reset flow to offer, and the CAPTCHA
// only renders when this instance has Turnstile configured.
const { providers } = useAuthProviders();

const email = ref("");

const token = ref("");
const loading = ref(true);
const submitting = ref(false);
const route = useRoute();

onMounted(async () => {
	token.value = route.query.token as string;

    loading.value = false;
});

const { run } = useApi();

async function onSubmit() {
	const response = await run(
		() => $fetch<IActionResult<string | null>>("/api/email/forgotPassword", {
			method: "POST",
			body: {
				token: token.value,
				email: email.value,
				turnstileToken: turnstileToken.value
			},
		}),
		{ pending: submitting, errorTitle: "Couldn't send reset email" }
	);

	if (!response) return;

	if (!response.Success) {
		forgotError.value = response.ResponseObject ?? "A forgot password error occurred";
	}
	else {
		navigateTo("/forgotpasswordsent");
	}
}

</script>
