<template>
	<AuthShell title="Create an account" description="Your timeline starts with the first timer.">
		<form class="flex flex-col gap-4" novalidate @submit.prevent="onSubmit">
			<UFormField label="Name" name="username">
				<UInput v-model="username" type="text" autocomplete="name" />
			</UFormField>
			<UFormField label="Email" name="email">
				<UInput v-model="email" type="email" autocomplete="email" />
			</UFormField>
			<UFormField label="Password" name="password">
				<UInput v-model="password" type="password" autocomplete="new-password" />
			</UFormField>
			<UFormField label="Retype password" name="retypePassword">
				<UInput v-model="retypePassword" type="password" autocomplete="new-password" />
			</UFormField>
			<!-- <UInput v-model="invitationCode" type="password" placeholder="Invitation Code" /> -->
			<div v-if="providers.Turnstile" class="flex justify-center">
				<NuxtTurnstile v-model="turnstileToken" />
			</div>
			<div v-if="signupError !== null" role="alert">
				<UAlert title="Couldn't sign up" icon="i-lucide-triangle-alert" :description="signupError ?? ''" color="error" variant="subtle" />
			</div>
			<UButton block class="cursor-pointer" type="submit">Sign up</UButton>
			<AuthProviderButtons google-text="Sign up with Google" apple-text="Sign up with Apple" />
		</form>
		<template #footer>
			<p>Already have an account? <ULink to="/login" class="font-medium text-primary hover:underline">Log in</ULink></p>
		</template>
	</AuthShell>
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

// The CAPTCHA is only rendered when this instance has it configured; the
// server skips the check behind it to match.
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
		await navigateTo("/today");
	}
}
</script>
