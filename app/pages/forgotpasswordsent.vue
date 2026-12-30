<template>
	<AuthCard title="Password Reset Email Sent" description="If an account uses that address, a link to choose a new password is on its way.">
		<UButton to="/login" size="xl" block>Back to sign in</UButton>
	</AuthCard>
</template>

<script setup lang="ts">

definePageMeta({
	layout: "auth"
});

useHead({ title: "Password Reset Email Sent" });

</script>
