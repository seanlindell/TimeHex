<template>
	<div class="min-h-screen flex flex-col items-center justify-center p-4">
    <h1 class="md:text-8xl text-6xl font-bold mb-4"><span class="text-emerald-500">Time</span>Hex</h1>
    <ULink class="text-xl mb-8 text-center max-w-2xl" href="/login">
      {{ message }}
    </ULink>
  </div>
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
		message.value = "There was an error verifying your email. Click here to try signing in.";
		return;
	}

	if (response.Success) {
		message.value = "Your email has been verified. Click here to sign in.";
	}
	else {
		message.value = "There was an error verifying your email: " + response.Message;
	}
});

</script>
