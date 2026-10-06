<template>
	<AuthShell title="Check your email" description="If that address has an account, a reset link is on its way.">
		<p class="text-sm text-muted">The link is good for a short while. If nothing arrives, check the spam folder, then try again.</p>
		<UButton to="/login" block class="mt-5 cursor-pointer" color="neutral" variant="outline">Back to log in</UButton>
	</AuthShell>
</template>

<script setup lang="ts">

definePageMeta({
	layout: "auth"
});

</script>
