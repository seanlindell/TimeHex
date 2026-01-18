<template>
	<div class="flex min-h-full flex-col justify-center px-6 py-12 lg:px-8">
		<div class="sm:mx-auto sm:w-full sm:max-w-md">
			<h2 class="mt-10 text-center text-2xl font-bold leading-9 tracking-tight">
				Sign Up for a TimeHex Account
			</h2>
    	</div>
		<div class="mt-10 sm:mx-auto sm:w-full sm:max-w-md">
			<UCard>
				<div class="flex flex-col gap-2">
					<UInput v-model="username" type="text" placeholder="name" />
					<UInput v-model="email" type="email" placeholder="email" />
					<UInput v-model="password" type="password" placeholder="password" />
					<UInput v-model="invitationCode" type="password" placeholder="invitation code" />
					<div class="flex justify-center">
						<NuxtTurnstile v-model="turnstileToken" />
					</div>
					<div v-if="signupError !== null" class="my-4">
						<UAlert title="Signup Error" icon="mingcute:warning-line" :description="signupError ?? ''" color="error" variant="subtle" />
					</div>
					<UButton block @click.prevent="onSubmit">Sign Up</UButton>
					<UButton block class="cursor-pointer" to="/login">Sign In</UButton>
				</div>
			</UCard>
		</div>
	</div>
</template>

<script setup lang="ts">
definePageMeta({
	middleware: "block-guest-route",
	layout: "auth"
});

const username = ref("");
const email = ref("");
const password = ref("");
const invitationCode = ref("");

const turnstileToken = ref("");
const signupError = ref(null);

async function onSubmit() {
	const response = await $fetch("/api/auth/signup", {
		method: "POST",
		body: {
			username: username.value,
			email: email.value,
			password: password.value,
			invitationCode: invitationCode.value,
			timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
			turnstileToken: turnstileToken.value,
		},
	});

	if (response.statusCode !== 200) {
		signupError.value = JSON.parse(response.body)?.message ?? "A signup error occurred";
	}
	else {
		navigateTo("/dashboard");
	}
}
</script>

<style></style>
