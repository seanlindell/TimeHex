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
					<UInput type="text" placeholder="name" v-model="username" />
					<UInput type="email" placeholder="email" v-model="email" />
					<UInput type="password" placeholder="password" v-model="password" />
					<UInput type="password" placeholder="invitation code" v-model="invitationCode" />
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

async function onSubmit() {
	try {
		await $fetch("/api/auth/signup", {
			method: "POST",
			body: {
				username: username.value,
				email: email.value,
				password: password.value,
				invitationCode: invitationCode.value,
				timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
			},
		});

		// Redirect on success
		navigateTo("/dashboard");
	} catch (error) {
		// Handle error (e.g., show a message to the user)
		console.error("Signup failed:", error);
	}
}
</script>

<style></style>
