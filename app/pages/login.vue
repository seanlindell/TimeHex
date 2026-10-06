<template>
	<AuthCard title="Welcome back" subtitle="Sign in to pick up where you left off.">
		<form class="flex flex-col gap-4" novalidate @submit.prevent="login">
			<UFormField label="Email" name="email" size="xl">
				<UInput v-model="email" class="w-full" type="email" autocomplete="email" />
			</UFormField>
			<UFormField label="Password" name="password" size="xl">
				<UInput v-model="password" class="w-full" type="password" autocomplete="current-password" />
			</UFormField>
			<UCheckbox v-model="rememberMe" label="Remember me" />
			<div v-if="signInError !== null" role="alert">
				<UAlert title="Couldn't sign in" icon="i-lucide-triangle-alert" :description="signInError ?? ''" color="error" variant="subtle" />
			</div>
			<UButton size="xl" block type="submit">Log in</UButton>
			<template v-if="providers.Google || providers.Apple">
				<div class="flex items-center gap-3 text-xs text-muted"><span class="h-px flex-1 bg-border" aria-hidden="true" />or<span class="h-px flex-1 bg-border" aria-hidden="true" /></div>
				<div v-if="providers.Google" class="flex justify-center">
					<GoogleSignupButton :button-text="'Sign in with Google'" />
				</div>
				<div v-if="providers.Apple" class="flex justify-center">
					<AppleSignupButton :button-text="'Sign in with Apple'" />
				</div>
			</template>
			<div v-if="providers.Email" class="text-center text-sm">
				<ULink class="text-primary font-medium hover:underline underline-offset-2" to="/forgotpassword">Forgot your password?</ULink>
			</div>
		</form>
		<template #footer>
			New here? <ULink class="text-primary font-medium hover:underline underline-offset-2" to="/signup">Create an account</ULink>
		</template>
	</AuthCard>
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
