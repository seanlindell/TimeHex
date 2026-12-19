<template>
	<div class="flex flex-wrap items-center gap-3">
		<UButton v-if="loggedIn" to="/dashboard" size="xl">Open your dashboard</UButton>
		<UButton v-else-if="signupsOpen" to="/signup" size="xl">Create an account</UButton>
		<p v-else>New sign-ups are closed right now.</p>
		<slot />
	</div>
</template>

<script lang="ts" setup>
const { loggedIn } = useUserSession();
const signupsOpen = useSignupsOpen();
</script>
