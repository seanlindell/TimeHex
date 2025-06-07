<template>
	<div>
		<div>
			<UInput type="text" placeholder="name" v-model="username" />
			<UInput type="email" placeholder="email" v-model="email" />
			<UInput type="password" placeholder="password" v-model="password" />
		</div>
		<div>
			<button @click.prevent="onSubmit">Create</button> or
			<NuxtLink to="/login">Sign In</NuxtLink>
		</div>
	</div>
</template>

<script setup lang="ts">
definePageMeta({
	layout: "auth"
});

const username = ref("");
const email = ref("");
const password = ref("");

async function onSubmit() {
	try {
		await $fetch("/api/auth/signup", {
			method: "POST",
			body: {
				username: username.value,
				email: email.value,
				password: password.value,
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
