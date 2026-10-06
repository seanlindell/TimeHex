<template>
	<AuthCard title="Set a new password" subtitle="Choose something you haven't used here before.">
		<form class="flex flex-col gap-4" novalidate @submit.prevent="onSubmit">
			<UFormField label="New password" name="password" size="xl">
				<UInput v-model="password" class="w-full" type="password" autocomplete="new-password" />
			</UFormField>
			<UFormField label="Retype password" name="retypePassword" size="xl">
				<UInput v-model="retypePassword" class="w-full" type="password" autocomplete="new-password" />
			</UFormField>
			<div v-if="providers.Turnstile" class="flex justify-center">
				<NuxtTurnstile v-model="turnstileToken" />
			</div>
			<div v-if="resetError !== null" role="alert">
				<UAlert title="Couldn't reset the password" icon="i-lucide-triangle-alert" :description="resetError ?? ''" color="error" variant="subtle" />
			</div>
			<UButton size="xl" block :loading="submitting" type="submit">Save password</UButton>
		</form>
	</AuthCard>
</template>

<script setup lang="ts">
import type { IActionResult } from "~~/shared/types/view/interfaces/IActionResult";

definePageMeta({
	layout: "auth"
});

const resetError = ref<string | null>(null);
const turnstileToken = ref("");

// The CAPTCHA only renders when this instance has Turnstile configured; the
// endpoint skips verification to match.
const { providers } = useAuthProviders();

const password = ref("");
const retypePassword = ref("");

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
		() => $fetch<IActionResult<null>>("/api/email/completeResetPassword", {
			method: "POST",
			body: {
				token: token.value,
				password: password.value,
				retypePassword: retypePassword.value,
				turnstileToken: turnstileToken.value
			},
		}),
		{ pending: submitting, errorTitle: "Couldn't reset password" }
	);

	if (!response) return;

	if (!response.Success) {
		resetError.value = response.Message ?? "A reset password error occurred";
	}
	else {
		navigateTo("/dashboard");
	}
}

</script>
