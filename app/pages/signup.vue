<template>
	<CockpitAuthPanel title="Sign up" description="A panel of your own.">
		<form class="flex flex-col gap-3" novalidate @submit.prevent="onSubmit">
			<UFormField label="Name" name="username">
				<UInput v-model="username" class="w-full" type="text" autocomplete="name" />
			</UFormField>
			<UFormField label="Email" name="email">
				<UInput v-model="email" class="w-full" type="email" autocomplete="email" />
			</UFormField>
			<UFormField label="Password" name="password">
				<UInput v-model="password" class="w-full" type="password" autocomplete="new-password" />
			</UFormField>
			<UFormField label="Retype password" name="retypePassword">
				<UInput v-model="retypePassword" class="w-full" type="password" autocomplete="new-password" />
			</UFormField>
			<!-- <UInput v-model="invitationCode" type="password" placeholder="Invitation Code" /> -->
			<div v-if="providers.Turnstile" class="flex justify-center">
				<NuxtTurnstile v-model="turnstileToken" />
			</div>
			<div v-if="signupError !== null" role="alert">
				<UAlert title="Signup Error" icon="i-lucide-triangle-alert" :description="signupError ?? ''" color="error" variant="subtle" />
			</div>
			<UButton block type="submit" class="mt-1">Sign up</UButton>
			<div v-if="providers.Google || providers.Apple" class="text-center text-xs text-muted">or</div>
			<div v-if="providers.Google" class="flex justify-center">
				<GoogleSignupButton :button-text="'Sign Up with Google'" />
			</div>
			<div v-if="providers.Apple" class="flex justify-center">
				<AppleSignupButton :button-text="'Sign Up with Apple'" />
			</div>
		</form>
		<template #footer>
			<ULink to="/login" class="hover:text-highlighted focus-ring rounded-sm">Already have an account? Log in</ULink>
		</template>
	</CockpitAuthPanel>
</template>

<script setup lang="ts">
import type { IActionResult } from "~~/shared/types/view/interfaces/IActionResult";

definePageMeta({
	middleware: "block-guest-route",
	layout: "auth"
});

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

const { run } = useApi();
const { fetch: refreshSession } = useUserSession();

async function onSubmit() {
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
