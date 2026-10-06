<template>
	<AuthCard title="Email verification">
		<p class="text-default" role="status">{{ message || "Verifying…" }}</p>
		<UButton to="/login" size="xl" block class="mt-6">Go to log in</UButton>
	</AuthCard>
</template>

<script setup lang="ts">
import type { IActionResult } from "~~/shared/types/view/interfaces/IActionResult";

definePageMeta({
	layout: "auth"
});

const message = ref("");
const token = ref("");
const route = useRoute();

const { run } = useApi();

onMounted(async () => {
	token.value = route.query.token as string;

	const response = await run(
		() => $fetch<IActionResult<null>>(`/api/email/completeVerification?token=${token.value}`),
		{ errorTitle: "Couldn't verify email" }
	);

	if (!response) {
		message.value = "There was an error verifying your email. Try signing in.";
		return;
	}

	if (response.Success) {
		message.value = "Your email has been verified.";
	}
	else {
		message.value = "There was an error verifying your email: " + response.Message;
	}
});

</script>
