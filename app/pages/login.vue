<template>
	<CockpitAuthPanel title="Log in" description="Back to the panel.">
		<form class="flex flex-col gap-3" novalidate @submit.prevent="login">
			<UFormField label="Email" name="email">
				<UInput v-model="email" class="w-full" type="email" autocomplete="email" />
			</UFormField>
			<UFormField label="Password" name="password">
				<UInput v-model="password" class="w-full" type="password" autocomplete="current-password" />
			</UFormField>
			<UCheckbox v-model="rememberMe" label="Remember me" />
			<div v-if="signInError !== null" role="alert">
				<UAlert title="Login Error" icon="i-lucide-triangle-alert" :description="signInError ?? ''" color="error" variant="subtle" />
			</div>
			<UButton block type="submit" class="mt-1">Log in</UButton>
			<div v-if="providers.Google || providers.Apple" class="text-center text-xs text-muted">or</div>
			<div v-if="providers.Google" class="flex justify-center">
				<GoogleSignupButton :button-text="'Sign In with Google'" />
			</div>
			<div v-if="providers.Apple" class="flex justify-center">
				<AppleSignupButton :button-text="'Sign In with Apple'" />
			</div>
		</form>
		<template #footer>
			<ULink to="/signup" class="hover:text-highlighted focus-ring rounded-sm">Don't have an account? Sign up</ULink>
			<ULink v-if="providers.Email" to="/forgotpassword" class="hover:text-highlighted focus-ring rounded-sm">Forgot your password?</ULink>
		</template>
	</CockpitAuthPanel>
</template>

<script lang="ts" setup>
import type { IActionResult } from "~~/shared/types/view/interfaces/IActionResult";

definePageMeta({
	middleware: "block-guest-route",
	layout: "auth"
});

const route = useRoute();
const query = route.query;

// Google/Apple sign-in and the password-reset link are only offered when this
// instance has the integration behind them configured.
const { providers } = useAuthProviders();

const email = ref("");
const password = ref("");
const rememberMe = ref(false);

const signInError = ref<string | null>(query.error as string || null);

const { run } = useApi();
const { fetch: refreshSession } = useUserSession();

async function login() {
	const response = await run(
		() => $fetch<IActionResult<null>>("/api/auth/login", {
			method: "POST",
			body: {
				email: email.value,
				password: password.value,
				rememberMe: rememberMe.value
			},
		}),
		{ errorTitle: "Couldn't sign in" }
	);

	if (!response) return;

	if (response.Success) {
		// The response set the session cookie, but the client-side session state
		// is still "logged out". Refresh it before navigating through the router,
		// which also applies the base path on a sub-path deployment (#200).
		await refreshSession();
		await navigateTo("/dashboard");
	}
	else {
		signInError.value = response.Message ?? "A login error occurred";
	}
}
</script>
