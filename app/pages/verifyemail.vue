<template>
	<AuthShell title="Email verification">
		<p class="text-sm text-highlighted">{{ message || "Checking the link…" }}</p>
		<UButton to="/login" block class="mt-5 cursor-pointer">Go to log in</UButton>
	</AuthShell>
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
