<template>
	<AuthCard title="Login">
		<form method="post" class="flex flex-col gap-4" novalidate @submit.prevent="login">
			<UFormField label="Email" name="email" size="lg">
				<UInput v-model="email" size="xl" class="block w-full" type="email" autocomplete="email" />
			</UFormField>
			<UFormField label="Password" name="password" size="lg">
				<UInput v-model="password" size="xl" class="block w-full" type="password" autocomplete="current-password" />
			</UFormField>
			<UCheckbox v-model="rememberMe" label="Remember me" />
			<div v-if="notice !== null" role="status">
				<UAlert :title="notice.title" icon="i-lucide-circle-check" :description="notice.description" color="primary" variant="subtle" />
			</div>
			<div v-if="signInError !== null" role="alert">
				<UAlert title="Login Error" icon="i-lucide-triangle-alert" :description="signInError ?? ''" color="error" variant="subtle" />
			</div>
			<UButton size="xl" block class="cursor-pointer mt-1" type="submit">Login</UButton>
			<div v-if="providers.Google || providers.Apple" class="relative py-1 flex items-center justify-center">
				<span class="absolute inset-x-0 h-px bg-default border-t border-default" aria-hidden="true" />
				<span class="relative bg-default px-3 text-xs text-muted">or</span>
			</div>
			<div v-if="providers.Google" class="text-center">
				<GoogleSignupButton :button-text="'Sign In with Google'" />
			</div>
			<div v-if="providers.Apple" class="text-center">
				<AppleSignupButton :button-text="'Sign In with Apple'" />
			</div>
		</form>

		<template v-if="signupsOpen || providers.Email" #footer>
			<div v-if="signupsOpen">
				<ULink class="cursor-pointer font-semibold text-primary hover:underline rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary" to="/signup">
					Don't have an account? Sign Up
				</ULink>
			</div>
			<div v-if="providers.Email">
				<ULink class="cursor-pointer text-muted hover:text-highlighted hover:underline rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary" to="/forgotpassword">
					Forgot Password?
				</ULink>
			</div>
		</template>
	</AuthCard>
</template>

<script lang="ts" setup>
import { APPLE_ACCESS_REMAINS_MESSAGE } from "~~/shared/utils/appleAccess";
import type { IActionResult } from "~~/shared/types/view/interfaces/IActionResult";

definePageMeta({
	middleware: "block-guest-route",
	layout: "auth"
});

useHead({ title: "Log in" });

const route = useRoute();
const query = route.query;

// Google/Apple sign-in and the password-reset link are only offered when this
// instance has the integration behind them configured.
const { providers } = useAuthProviders();
const signupsOpen = useSignupsOpen();

const email = ref("");
const password = ref("");
const rememberMe = ref(false);

const signInError = ref<string | null>(resolveLoginError(query.error));
const NOTICES = {
	// After a completed reset, which signs every browser out (#287).
	password_reset: {
		title: "Password Reset",
		description: "Your password has been reset and every device signed out. Sign in with the new password.",
	},
	apple_access_remains: { title: "Account Deleted", description: APPLE_ACCESS_REMAINS_MESSAGE },
};
const notice = query.notice === "password_reset" || query.notice === "apple_access_remains"
	? NOTICES[query.notice]
	: null;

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
