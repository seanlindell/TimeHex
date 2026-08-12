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
					<div class="text-4xl font-bold">Forgot Password</div>
				</div>
				<div v-if="!providers.Email" class="flex flex-col gap-2">
					<UAlert
						title="Password reset unavailable"
						icon="mingcute:warning-line"
						description="This server has no email provider configured, so reset emails can't be sent. Ask its administrator to reset your password."
						color="warning"
						variant="subtle"
					/>
					<div class="text-center text-sm">
						<ULink block class="cursor-pointer" to="/login">Back to sign in</ULink>
					</div>
				</div>
				<div v-else class="flex flex-col gap-2">
					<UInput v-model="email" type="email" placeholder="Email" />
					<div v-if="providers.Turnstile" class="flex justify-center">
						<NuxtTurnstile v-model="turnstileToken" />
					</div>
					<div v-if="forgotError !== null" class="my-4">
						<UAlert title="Forgot Error" icon="mingcute:warning-line" :description="forgotError ?? ''" color="error" variant="subtle" />
					</div>
					<UButton size="xl" block class="cursor-pointer" :loading="submitting" @click.prevent="onSubmit">Send Reset Email</UButton>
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

const forgotError = ref<string | null>(null);
const turnstileToken = ref("");

// Without an email provider there is no reset flow to offer, and the CAPTCHA
// only renders when this instance has Turnstile configured.
const { providers } = useAuthProviders();

const email = ref("");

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
		() => $fetch<IActionResult<string | null>>("/api/email/forgotPassword", {
			method: "POST",
			body: {
				token: token.value,
				email: email.value,
				turnstileToken: turnstileToken.value
			},
		}),
		{ pending: submitting, errorTitle: "Couldn't send reset email" }
	);

	if (!response) return;

	if (!response.Success) {
		forgotError.value = response.ResponseObject ?? "A forgot password error occurred";
	}
	else {
		navigateTo("/forgotpasswordsent");
	}
}

</script>