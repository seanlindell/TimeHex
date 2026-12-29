<template>
	<UApp>
		<main class="min-h-screen flex flex-col items-center justify-center bg-(--th-shell) px-6 py-12 text-center">
			<HexScore :value="0" :size="168" :stroke="8"><span class="display text-4xl text-highlighted tabular-nums">{{ statusCode }}</span></HexScore>
			<h1 class="display mt-8 text-4xl text-highlighted">{{ heading }}</h1>
			<p class="mt-3 max-w-md text-muted">{{ description }}</p>
			<UButton :to="homePath" size="xl" class="mt-8 cursor-pointer" @click.prevent="handleReturn">{{ homeLabel }}</UButton>
		</main>
	</UApp>
</template>

<script setup lang="ts">
import type { NuxtError } from "#app";

const props = defineProps<{
	error: NuxtError;
}>();

const { loggedIn } = useUserSession();

const statusCode = computed(() => props.error.statusCode ?? 500);
const isNotFound = computed(() => statusCode.value === 404);
const heading = computed(() => (isNotFound.value ? "Page not found" : "Something went wrong"));
const description = computed(() =>
	isNotFound.value
		? "The page you requested could not be found."
		: "An unexpected error occurred. Please try again.",
);

const homePath = computed(() => (loggedIn.value ? "/dashboard" : "/"));
const homeLabel = computed(() => (loggedIn.value ? "Back to dashboard" : "Back to home"));

// Fixed copy only: never reflect the raw path or error message in the document
// title or body (SEC2-12, MOB-12).
useHead(() => ({
	title: `${heading.value} · TimeHex`,
}));

function handleReturn() {
	clearError({ redirect: homePath.value });
}
</script>
