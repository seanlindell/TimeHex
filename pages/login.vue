<template>
	<div>
		<div>
			<div>
				<UInput type="email" placeholder="email" v-model="email" />
				<UInput
					type="password"
					placeholder="password"
					v-model="password"
				/>
			</div>
			<div>
				<UButton class="cursor-pointer" @click="login">Login</UButton> or
				<UButton to="/signup">Sign Up</UButton>
			</div>
		</div>
	</div>
</template>

<script lang="ts" setup>
definePageMeta({
	middleware: "block-guest-route",
});

const email = ref("");
const password = ref("");

async function login() {
	try {
		const response = await $fetch("/api/auth/login", {
			method: "POST",
			body: {
				email: email.value,
				password: password.value,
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
