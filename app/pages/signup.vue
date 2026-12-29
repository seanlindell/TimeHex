<template>
	<AuthCard title="Sign Up">
		<div v-if="!signupsOpen" class="flex flex-col gap-4">
			<UAlert
				title="Signups Closed"
				icon="i-lucide-lock"
				description="This instance is not accepting signups right now."
				color="neutral"
				variant="subtle"
			/>
		</div>
		<form v-else method="post" class="flex flex-col gap-4" novalidate @submit.prevent="onSubmit">
			<UFormField label="Name" name="username" size="lg">
				<UInput v-model="username" size="xl" class="w-full" type="text" autocomplete="name" />
			</UFormField>
			<UFormField label="Email" name="email" size="lg">
				<UInput v-model="email" size="xl" class="w-full" type="email" autocomplete="email" />
			</UFormField>
			<UFormField label="Password" name="password" size="lg" :help="`At least ${PASSWORD_MIN_LENGTH} characters.`">
				<UInput v-model="password" size="xl" class="w-full" type="password" autocomplete="new-password" />
			</UFormField>
			<UFormField label="Retype Password" name="retypePassword" size="lg">
				<UInput v-model="retypePassword" size="xl" class="w-full" type="password" autocomplete="new-password" />
			</UFormField>
			<!-- <UInput v-model="invitationCode" size="xl" type="password" placeholder="Invitation Code" /> -->
			<div v-if="providers.Turnstile" class="flex justify-center">
				<NuxtTurnstile v-model="turnstileToken" />
			</div>
			<div v-if="signupError !== null" role="alert">
				<UAlert title="Signup Error" icon="i-lucide-triangle-alert" :description="signupError ?? ''" color="error" variant="subtle" />
			</div>
			<UButton size="xl" block class="cursor-pointer mt-1" type="submit">Sign Up</UButton>
			<div v-if="providers.Google || providers.Apple" class="relative py-1 flex items-center justify-center">
				<span class="absolute inset-x-0 h-px bg-default border-t border-default" aria-hidden="true" />
				<span class="relative bg-default px-3 text-xs text-muted">or</span>
			</div>
			<div v-if="providers.Google" class="text-center">
				<GoogleSignupButton :button-text="'Sign Up with Google'" />
			</div>
			<div v-if="providers.Apple" class="text-center">
				<AppleSignupButton :button-text="'Sign Up with Apple'" />
			</div>
		</form>

		<template #footer>
			<ULink class="cursor-pointer font-semibold text-primary hover:underline rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary" to="/login">
				Already have an account? Sign In
			</ULink>
		</template>
	</AuthCard>
</template>

<script setup lang="ts">
import type { IActionResult } from "~~/shared/types/view/interfaces/IActionResult";
import { PASSWORD_MIN_LENGTH, passwordError } from "~~/shared/utils/password";

definePageMeta({
	middleware: "block-guest-route",
	layout: "auth"
});

useHead({ title: "Sign up" });

const username = ref("");
const email = ref("");
const password = ref("");
const retypePassword = ref("");
// const invitationCode = ref("");

const turnstileToken = ref("");
const signupError = ref<string | null>(null);

// The CAPTCHA and the OAuth buttons are only rendered when this instance has
// them configured; the server skips the checks behind them to match.
const { providers } = useAuthProviders();
const signupsOpen = useSignupsOpen();

const { run } = useApi();
const { fetch: refreshSession } = useUserSession();

async function onSubmit() {
	// The same rule the server applies, so a refusal shows before the round trip.
	const localError = passwordError(password.value)
		?? (password.value !== retypePassword.value ? "Passwords do not match" : null);
	if (localError !== null) {
		signupError.value = localError;
		return;
	}

	const response = await run(
		() => $fetch<IActionResult<null>>("/api/auth/signup", {
			method: "POST",
			body: {
				username: username.value,
				email: email.value,
				password: password.value,
				retypePassword: retypePassword.value,
				// invitationCode: invitationCode.value,
				timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
				turnstileToken: turnstileToken.value,
			},
		}),
		{ errorTitle: "Couldn't sign up" }
	);

	if (!response) return;

	if (!response.Success) {
		signupError.value = response.Message ?? "A signup error occurred";
	}
	else {
		// The response set the session cookie, but the client-side session state
		// is still "logged out". Refresh it before navigating through the router,
		// which also applies the base path on a sub-path deployment (#200).
		await refreshSession();
		await navigateTo("/dashboard");
	}
}
</script>
