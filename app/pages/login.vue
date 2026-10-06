<template>
	<AuthShell title="Log in" description="Pick up where the timer left off.">
		<form class="flex flex-col gap-4" novalidate @submit.prevent="login">
			<UFormField label="Email" name="email">
				<UInput v-model="email" type="email" autocomplete="email" />
			</UFormField>
			<UFormField label="Password" name="password">
				<UInput v-model="password" type="password" autocomplete="current-password" />
			</UFormField>
			<UCheckbox v-model="rememberMe" label="Remember me" />
			<div v-if="signInError !== null" role="alert">
				<UAlert title="Couldn't log in" icon="i-lucide-triangle-alert" :description="signInError ?? ''" color="error" variant="subtle" />
			</div>
			<UButton block class="cursor-pointer" type="submit">Log in</UButton>
			<AuthProviderButtons google-text="Sign in with Google" apple-text="Sign in with Apple" />
		</form>
		<template #footer>
			<p>New here? <ULink to="/signup" class="font-medium text-primary hover:underline">Create an account</ULink></p>
			<p v-if="providers.Email"><ULink to="/forgotpassword" class="hover:text-highlighted hover:underline">Forgot your password?</ULink></p>
		</template>
	</AuthShell>
</template>

<script lang="ts" setup>
import type { IActionResult } from "~~/shared/types/view/interfaces/IActionResult";

definePageMeta({
	middleware: "block-guest-route",
	layout: "auth"
});

const route = useRoute();
const query = route.query;

// The password-reset link is only offered when this instance can send email.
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
		await navigateTo("/today");
	}
	else {
		signInError.value = response.Message ?? "A login error occurred";
	}
}
</script>
