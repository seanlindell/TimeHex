<template>
    <div class="flex min-h-full flex-col justify-center px-6 py-12 lg:px-8">
		<div class="text-center">
			<h1 class="md:text-8xl text-6xl font-bold mb-4"><span class="text-primary">Time</span>Hex</h1>
    	</div>
		<div class="mt-10 sm:mx-auto sm:w-full sm:max-w-md">
			<UCard>
				<div class="flex justify-center gap-3 mt-3">
					<UIcon name="i-lucide-shield-user" size="48" aria-hidden="true" />
				</div>
				<div class="flex justify-center gap-3 mb-6">
					<h2 class="text-4xl font-bold">Forgot Password</h2>
				</div>
				<div v-if="!providers.Email" class="flex flex-col gap-2">
					<UAlert
						title="Password reset unavailable"
						icon="i-lucide-triangle-alert"
						description="This server has no email provider configured, so reset emails can't be sent. Ask its administrator to reset your password."
						color="warning"
						variant="subtle"
					/>
					<div class="text-center text-sm">
						<ULink block class="cursor-pointer" to="/login">Back to sign in</ULink>
					</div>
				</div>
				<form v-else method="post" class="flex flex-col gap-2" novalidate @submit.prevent="onSubmit">
					<UFormField label="Email" name="email">
						<UInput v-model="email" class="w-full" type="email" autocomplete="email" />
					</UFormField>
					<div v-if="providers.Turnstile" class="flex justify-center">
						<NuxtTurnstile v-model="turnstileToken" />
					</div>
					<div v-if="forgotError !== null" class="my-4" role="alert">
						<UAlert title="Forgot Error" icon="i-lucide-triangle-alert" :description="forgotError ?? ''" color="error" variant="subtle" />
					</div>
					<UButton size="xl" block class="cursor-pointer" :loading="submitting" type="submit">Send Reset Email</UButton>
				</form>
			</UCard>
		</div>
	</div>
</template>

<script setup lang="ts">
import type { IActionResult } from "~~/shared/types/view/interfaces/IActionResult";

definePageMeta({
	layout: "auth"
});

useHead({ title: "Forgot Password" });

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