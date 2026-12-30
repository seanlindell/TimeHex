<template>
	<UApp>
		<main class="min-h-screen flex flex-col items-center justify-center bg-(--th-shell) px-4 py-12 text-center">
			<NuxtLink
				:to="homePath"
				aria-label="TimeHex home"
				class="flex text-2xl sm:text-3xl mb-7 rounded-lg focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-primary"
				@click.prevent="handleReturn"
			>
				<TimeHexLogo />
			</NuxtLink>

			<div class="panel w-full max-w-md p-8 sm:p-10 flex flex-col items-center shadow-sm">
				<HexScore :value="0" :size="152" :stroke="8">
					<span class="display text-4xl text-highlighted tabular-nums">{{ statusCode }}</span>
				</HexScore>
				<h1 class="display mt-6 text-3xl sm:text-4xl text-highlighted">{{ heading }}</h1>
				<p class="mt-3 max-w-sm text-sm sm:text-base text-muted leading-relaxed">{{ description }}</p>
				<UButton :to="homePath" size="xl" class="mt-7 cursor-pointer" @click.prevent="handleReturn">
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
