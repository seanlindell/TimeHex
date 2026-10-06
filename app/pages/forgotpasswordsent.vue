<template>
	<AuthCard title="Check your inbox" subtitle="If that address has an account, a reset link is on its way. Look in spam too.">
		<UButton to="/login" size="xl" block variant="outline" color="neutral">Back to log in</UButton>
	</AuthCard>
</template>

<script setup lang="ts">

definePageMeta({
	layout: "auth"
});

</script>
