<template>
	<div class="min-h-screen flex flex-col items-center justify-center p-4">
    <h1 class="md:text-8xl text-6xl font-bold mb-4"><span class="text-primary">Time</span>Hex</h1>
    <ULink class="text-xl mb-8 text-center max-w-2xl" :to="destination">
      {{ message }}
    </ULink>
  </div>
</template>

<script setup lang="ts">
import type { IActionResult } from "~~/shared/types/view/interfaces/IActionResult";

definePageMeta({
	layout: "auth"
});

useHead({ title: "Verify Email" });

const message = ref("");
const route = useRoute();

const { run } = useApi();
const { loggedIn } = useUserSession();
const destination = computed(() => loggedIn.value ? "/dashboard" : "/login");
const actionPrompt = computed(() => loggedIn.value ? "Go to dashboard." : "Click here to sign in.");

onMounted(async () => {
	const rawToken = route.query.token;
	const token = typeof rawToken === "string" ? rawToken.trim() : "";

	if (!token) {
		message.value = `Invalid verification link. ${actionPrompt.value}`;
		return;
	}

	const response = await run(
		() => $fetch<IActionResult<null>>("/api/email/completeVerification", {
			query: { token },
		}),
		{ errorTitle: "Couldn't verify email" }
	);

	if (!response) {
		message.value = loggedIn.value
			? "There was an error verifying your email. Go to dashboard."
			: "There was an error verifying your email. Click here to try signing in.";
		return;
	}

	if (response.Success) {
		if (response.Message === "This email is already verified") {
			message.value = `This email is already verified. ${actionPrompt.value}`;
		}
		else {
			message.value = `Your email has been verified. ${actionPrompt.value}`;
		}
	}
	else {
		message.value = "There was an error verifying your email: " + response.Message;
	}
});

</script>
