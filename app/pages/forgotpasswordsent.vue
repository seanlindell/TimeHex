<template>
	<CockpitAuthPanel title="Reset email sent" description="Check your inbox and spam folder for the link.">
		<UButton to="/login" block color="neutral" variant="outline">Back to log in</UButton>
	</CockpitAuthPanel>
</template>

<script setup lang="ts">

definePageMeta({
	layout: "auth"
});

</script>
