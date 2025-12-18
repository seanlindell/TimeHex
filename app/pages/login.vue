<template>
	<div class="flex min-h-full flex-col justify-center px-6 py-12 lg:px-8">
		<div class="sm:mx-auto sm:w-full sm:max-w-md">
			<h2 class="mt-10 text-center text-2xl font-bold leading-9 tracking-tight">
				Sign in to your TimeHex account
			</h2>
    	</div>
		<div class="mt-10 sm:mx-auto sm:w-full sm:max-w-md">
			<UCard>
				<div class="flex flex-col gap-2">
					<UInput class="block" type="email" placeholder="email" v-model="email" />
					<UInput class="block" type="password" placeholder="password" v-model="password" />
					<UCheckbox class="self-center" type="checkbox" label="Remember me" v-model="rememberMe" />
					<UButton block class="cursor-pointer" @click="login">Login</UButton>
					<UButton block to="/signup">Sign Up</UButton>
				</div>
			</UCard>
		</div>
	</div>
</template>

<script lang="ts" setup>
definePageMeta({
	middleware: "block-guest-route",
	layout: "auth"
});

const email = ref("");
const password = ref("");
const rememberMe = ref(false);

async function login() {
	try {
		const response = await $fetch("/api/auth/login", {
			method: "POST",
			body: {
				email: email.value,
				password: password.value,
				rememberMe: rememberMe.value
			},
		});

		if (response.statusCode === 200) {
			window.location.href = "/dashboard";
		}
	} catch (error) {
		console.error("Login failed:", error);
	}
}
</script>

<style></style>
