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
					<div class="text-4xl font-bold">Reset Password</div>
				</div>
				<div class="flex flex-col gap-2">
					<UInput v-model="password" type="password" placeholder="Password" />
					<UInput v-model="retypePassword" type="password" placeholder="Retype Password" />
					<div v-if="providers.Turnstile" class="flex justify-center">
						<NuxtTurnstile v-model="turnstileToken" />
					</div>
					<div v-if="resetError !== null" class="my-4">
						<UAlert title="Reset Error" icon="mingcute:warning-line" :description="resetError ?? ''" color="error" variant="subtle" />
					</div>
					<UButton size="xl" block class="cursor-pointer" :loading="submitting" @click.prevent="onSubmit">Password Reset</UButton>
				</div>
			</UCard>
		</div>
	</div>
</template>

<script setup lang="ts">
import type { IActionResult } from "~~/shared/types/view/interfaces/IActionResult";

definePageMeta({
	layout: "auth"
});

const resetError = ref<string | null>(null);
const turnstileToken = ref("");

// The CAPTCHA only renders when this instance has Turnstile configured; the
// endpoint skips verification to match.
const { providers } = useAuthProviders();

const password = ref("");
const retypePassword = ref("");

const token = ref("");
const loading = ref(true);
const submitting = ref(false);
const route = useRoute();

onMounted(async () => {
	token.value = route.query.token as string;
	
    loading.value = false;
});

const { run } = useApi();

async function onSubmit() {
	const response = await run(
		() => $fetch<IActionResult<null>>("/api/email/completeResetPassword", {
			method: "POST",
			body: {
				token: token.value,
				password: password.value,
				retypePassword: retypePassword.value,
				turnstileToken: turnstileToken.value
			},
		}),
		{ pending: submitting, errorTitle: "Couldn't reset password" }
	);

	if (!response) return;

	if (!response.Success) {
		resetError.value = response.Message ?? "A reset password error occurred";
	}
	else {
		navigateTo("/dashboard");
	}
}

</script>
