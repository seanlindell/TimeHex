<template>
	<UApp>
		<NuxtRouteAnnouncer />
		<NuxtLoadingIndicator />
		<NuxtLayout>
			<NuxtPage />
		</NuxtLayout>
		<QuickCommand v-if="loggedIn" />
	</UApp>
</template>

<script setup lang="ts">
import { useEventListener } from "@vueuse/core";

useHead({
	titleTemplate: (title) => (title ? `${title} · TimeHex` : "TimeHex"),
});

const { loggedIn } = useUserSession();
const { open, show } = useQuickCommand();
// Accept both modifiers explicitly. Do not steal editor, IME or browser variants.
useEventListener("keydown", (event: KeyboardEvent) => {
	if (
		!loggedIn.value ||
		event.defaultPrevented ||
		event.repeat ||
		event.isComposing ||
		event.altKey ||
		event.shiftKey
	)
		return;
	if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== "k")
		return;
	const target = event.target;
	if (
		!open.value &&
		target instanceof HTMLElement &&
		(target.isContentEditable || target.closest("input, textarea, select"))
	)
		return;
	event.preventDefault();
	if (open.value) open.value = false;
	else show();
});
</script>
