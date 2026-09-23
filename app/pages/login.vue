<template>
	<div class="flex min-h-full flex-col justify-center px-6 py-12 lg:px-8">
		<div class="text-center">
			<h1 class="md:text-8xl text-6xl font-bold mb-4"><span class="text-emerald-500">Time</span>Hex</h1>
    	</div>
		<div class="mt-10 sm:mx-auto sm:w-full sm:max-w-md">
			<UCard>
				<div class="flex justify-center gap-3 mt-3">
					<UIcon name="mingcute:user-security-line" size="48" />
				</div>
				<div class="flex justify-center gap-3 mb-6">
					<div class="text-4xl font-bold">Login</div>
				</div>
				<div class="flex flex-col gap-2">
					<UInput v-model="email" class="block" type="email" placeholder="Email" />
					<UInput v-model="password" class="block" type="password" placeholder="Password" />
					<UCheckbox v-model="rememberMe" class="self-center" type="checkbox" label="Remember me" />
					<div v-if="signInError !== null" class="my-4">
						<UAlert title="Login Error" icon="mingcute:warning-line" :description="signInError ?? ''" color="error" variant="subtle" />
					</div>
					<UButton size="xl" block class="cursor-pointer" @click="login">Login</UButton>
					<div v-if="providers.Google || providers.Apple" class="text-center text-sm">or</div>
					<div v-if="providers.Google" class="text-center">
						<GoogleSignupButton :button-text="'Sign In with Google'" />
					</div>
					<div v-if="providers.Apple" class="text-center">
						<AppleSignupButton :button-text="'Sign In with Apple'" />
					</div>
					<div class="text-center text-sm">
						<ULink block class="cursor-pointer" to="/signup">Don't have an account? Sign Up</ULink>
					</div>
					<div v-if="providers.Email" class="text-center text-sm">
						<ULink block class="cursor-pointer" to="/forgotpassword">Forgot Password?</ULink>
					</div>
				</div>
			</UCard>
		</div>
	</div>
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

<style></style>
