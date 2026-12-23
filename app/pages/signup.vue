<template>
	<div class="flex min-h-full flex-col justify-center px-6 py-12 lg:px-8">
		<div class="text-center">
			<h1 class="md:text-8xl text-6xl font-bold mb-4"><span class="text-primary">Time</span>Hex</h1>
    	</div>
		<div class="mt-10 sm:mx-auto sm:w-full sm:max-w-md">
			<UCard>
				<div class="flex justify-center gap-3 mt-3">
					<UIcon name="i-lucide-user-plus" size="48" aria-hidden="true" />
				</div>
				<div class="flex justify-center gap-3 mb-6">
					<h2 class="text-4xl font-bold">Sign Up</h2>
				</div>
				<div v-if="!signupsOpen" class="flex flex-col gap-4">
					<UAlert
						title="Signups Closed"
						icon="i-lucide-lock"
						description="This instance is not accepting signups right now."
						color="neutral"
						variant="subtle"
					/>
					<div class="text-center text-sm">
						<ULink block class="cursor-pointer" to="/login">Already have an account? Sign In</ULink>
					</div>
				</div>
				<form v-else method="post" class="flex flex-col gap-2" novalidate @submit.prevent="onSubmit">
					<UFormField label="Name" name="username">
						<UInput v-model="username" class="w-full" type="text" autocomplete="name" />
					</UFormField>
					<UFormField label="Email" name="email">
						<UInput v-model="email" class="w-full" type="email" autocomplete="email" />
					</UFormField>
					<UFormField label="Password" name="password" :help="`At least ${PASSWORD_MIN_LENGTH} characters.`">
						<UInput v-model="password" class="w-full" type="password" autocomplete="new-password" />
					</UFormField>
					<UFormField label="Retype Password" name="retypePassword">
						<UInput v-model="retypePassword" class="w-full" type="password" autocomplete="new-password" />
					</UFormField>
					<!-- <UInput v-model="invitationCode" type="password" placeholder="Invitation Code" /> -->
					<div v-if="providers.Turnstile" class="flex justify-center">
						<NuxtTurnstile v-model="turnstileToken" />
					</div>
					<div v-if="signupError !== null" class="my-4" role="alert">
						<UAlert title="Signup Error" icon="i-lucide-triangle-alert" :description="signupError ?? ''" color="error" variant="subtle" />
					</div>
					<UButton size="xl" block class="cursor-pointer" type="submit">Sign Up</UButton>
					<div v-if="providers.Google || providers.Apple" class="text-center text-sm">or</div>
					<div v-if="providers.Google" class="text-center">
						<GoogleSignupButton :button-text="'Sign Up with Google'" />
					</div>
					<div v-if="providers.Apple" class="text-center">
						<AppleSignupButton :button-text="'Sign Up with Apple'" />
					</div>
					<div class="text-center text-sm">
						<ULink block class="cursor-pointer" to="/login">Already have an account? Sign In</ULink>
					</div>
				</form>
			</UCard>
		</div>
	</div>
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

<style></style>
