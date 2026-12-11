<template>
	<UApp>
		<main class="min-h-screen flex flex-col items-center justify-center px-6 py-12 text-center">
			<p class="text-sm font-semibold uppercase tracking-wide text-primary">
				Error {{ statusCode }}
			</p>
			<h1 class="mt-2 text-4xl font-bold tracking-tight">
				{{ heading }}
			</h1>
			<p class="mt-4 max-w-md text-base text-gray-600 dark:text-gray-300">
				{{ description }}
			</p>
			<div class="mt-8">
				<UButton
					:to="homePath"
					size="xl"
					class="cursor-pointer"
					@click.prevent="handleReturn"
				>
					{{ homeLabel }}
				</UButton>
			</div>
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
