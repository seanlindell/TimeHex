<template>
	<AuthCard title="Create your account" subtitle="A minute to set up, a tap to track.">
		<form class="flex flex-col gap-4" novalidate @submit.prevent="onSubmit">
			<UFormField label="Name" name="username" size="xl">
				<UInput v-model="username" class="w-full" type="text" autocomplete="name" />
			</UFormField>
			<UFormField label="Email" name="email" size="xl">
				<UInput v-model="email" class="w-full" type="email" autocomplete="email" />
			</UFormField>
			<UFormField label="Password" name="password" size="xl">
				<UInput v-model="password" class="w-full" type="password" autocomplete="new-password" />
			</UFormField>
			<UFormField label="Retype password" name="retypePassword" size="xl">
				<UInput v-model="retypePassword" class="w-full" type="password" autocomplete="new-password" />
			</UFormField>
			<!-- <UInput v-model="invitationCode" type="password" placeholder="Invitation Code" /> -->
			<div v-if="providers.Turnstile" class="flex justify-center">
				<NuxtTurnstile v-model="turnstileToken" />
			</div>
			<div v-if="signupError !== null" role="alert">
				<UAlert title="Couldn't sign up" icon="i-lucide-triangle-alert" :description="signupError ?? ''" color="error" variant="subtle" />
			</div>
			<UButton size="xl" block type="submit">Sign up</UButton>
			<template v-if="providers.Google || providers.Apple">
				<div class="flex items-center gap-3 text-xs text-muted"><span class="h-px flex-1 bg-border" aria-hidden="true" />or<span class="h-px flex-1 bg-border" aria-hidden="true" /></div>
				<div v-if="providers.Google" class="flex justify-center">
					<GoogleSignupButton :button-text="'Sign up with Google'" />
				</div>
				<div v-if="providers.Apple" class="flex justify-center">
					<AppleSignupButton :button-text="'Sign up with Apple'" />
				</div>
			</template>
		</form>
		<template #footer>
			Already have an account? <ULink class="text-primary font-medium hover:underline underline-offset-2" to="/login">Log in</ULink>
		</template>
	</AuthCard>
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
