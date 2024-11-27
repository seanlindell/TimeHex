<template>
	<div>
		<h1>Welcome to the landing page!</h1>
		<AppAlert> This is an auto-imported component </AppAlert>
		<br />
		<NuxtLink to="/dashboard">Dashboard</NuxtLink>
	</div>
</template>

<script setup lang="ts">
definePageMeta({
	middleware: "block-guest-route",
});

</script>
