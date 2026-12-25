<template>
    <div class="flex min-h-full flex-col justify-center px-6 py-12 lg:px-8">
		<div class="text-center">
			<h1 class="md:text-8xl text-6xl font-bold mb-4"><span class="text-primary">Time</span>Hex</h1>
    	</div>
		<div class="mt-10 sm:mx-auto sm:w-full sm:max-w-md">
			<UCard>
				<div class="flex justify-center gap-3 mt-3">
					<UIcon name="i-lucide-shield-user" size="48" aria-hidden="true" />
				</div>
				<div class="flex justify-center gap-3 mb-6">
					<h2 class="text-4xl font-bold">Reset Password</h2>
				</div>
				<div v-if="!providers.Email && !hasToken" class="flex flex-col gap-2">
					<UAlert
						title="Password reset unavailable"
						icon="i-lucide-triangle-alert"
						description="This server has no email provider configured, so reset emails can't be sent. Ask its administrator to reset your password."
						color="warning"
						variant="subtle"
					/>
					<div class="text-center text-sm">
						<ULink block class="cursor-pointer" to="/login">Back to sign in</ULink>
					</div>
				</div>
				<form v-else method="post" class="flex flex-col gap-2" novalidate @submit.prevent="onSubmit">
					<UFormField label="New Password" name="password" :help="`At least ${PASSWORD_MIN_LENGTH} characters.`">
						<UInput v-model="password" class="w-full" type="password" autocomplete="new-password" />
					</UFormField>
					<UFormField label="Retype Password" name="retypePassword">
						<UInput v-model="retypePassword" class="w-full" type="password" autocomplete="new-password" />
					</UFormField>
					<div v-if="providers.Turnstile" class="flex justify-center">
						<NuxtTurnstile v-model="turnstileToken" />
					</div>
					<div v-if="resetError !== null" class="my-4" role="alert">
						<UAlert title="Reset Error" icon="i-lucide-triangle-alert" :description="resetError ?? ''" color="error" variant="subtle" />
					</div>
					<UButton size="xl" block class="cursor-pointer" :loading="submitting" type="submit">Password Reset</UButton>
				</form>
			</UCard>
		</div>
	</div>
</template>

<script setup lang="ts">
import type { IActionResult } from "~~/shared/types/view/interfaces/IActionResult";
import { PASSWORD_MIN_LENGTH, passwordError } from "~~/shared/utils/password";

definePageMeta({
	layout: "auth"
});

useHead({ title: "Reset Password" });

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

// Without an email provider nobody can get a link, so the bare page has
// nothing to offer. A link that was already sent still works: completing a
// reset sends no mail.
const hasToken = computed(() => Boolean(route.query.token));

onMounted(async () => {
	token.value = route.query.token as string;
	
    loading.value = false;
});

const { run } = useApi();
const { clear: clearSession } = useUserSession();

async function onSubmit() {
	// The same rule the server applies, so a refusal shows before the round trip.
	const localError = passwordError(password.value)
		?? (password.value !== retypePassword.value ? "Passwords do not match" : null);
	if (localError !== null) {
		resetError.value = localError;
		return;
	}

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
		// The reset ended every session on the account (#287), this browser's
		// included if it had one, so clear what the client still holds and
		// sign in with the new password.
		await clearSession();
		await navigateTo("/login?notice=password_reset");
	}
}

</script>
