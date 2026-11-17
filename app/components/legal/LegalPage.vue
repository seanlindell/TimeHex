<template>
	<div class="min-h-screen flex flex-col">
		<header class="px-6 py-4 border-b border-gray-200 dark:border-gray-800">
			<NuxtLink
				to="/"
				class="text-2xl font-bold rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
				aria-label="TimeHex home"
			>
				<span class="text-primary">Time</span>Hex
			</NuxtLink>
		</header>

		<article class="legal-body flex-1 w-full max-w-3xl mx-auto px-6 py-10 space-y-6">
			<div class="space-y-2">
				<h1 class="text-4xl font-bold">{{ title }}</h1>
				<p class="text-sm text-gray-600 dark:text-gray-400">Last updated {{ legalDetails.lastUpdated }}</p>
			</div>
			<slot />
		</article>

		<footer class="px-6 py-8 border-t border-gray-200 dark:border-gray-800 space-y-3">
			<LegalLinks />
			<p class="text-center text-sm text-gray-600 dark:text-gray-400">
				TimeHex is operated by {{ legalDetails.operator }}.
			</p>
		</footer>
	</div>
</template>

<script lang="ts" setup>
// The shell every public legal page shares: a heading, the date the policies
// last changed, the page's sections, and the legal links. Reachable without
// signing in, so it never touches the session (the default layout's header
// would send a guest to /login).
const props = defineProps<{ title: string }>();

useHead({ title: `${props.title} · TimeHex` });
</script>

<style scoped>
/* The sections arrive through the slot, so their typography is set here
   rather than on every element of four pages. Plain CSS over Nuxt UI's own
   tokens, so the link colour follows the contrast-adjusted primary. */
.legal-body :deep(h2) {
	font-size: var(--text-2xl);
	line-height: var(--text-2xl--line-height);
	font-weight: 600;
	padding-top: 1rem;
}

.legal-body :deep(p),
.legal-body :deep(li) {
	line-height: 1.75rem;
}

.legal-body :deep(ul) {
	list-style: disc;
	padding-left: 1.5rem;
	display: flex;
	flex-direction: column;
	gap: 0.5rem;
}

.legal-body :deep(a) {
	color: var(--ui-primary);
	text-decoration: underline;
	text-underline-offset: 2px;
	border-radius: 0.125rem;
}

.legal-body :deep(a:focus-visible) {
	outline: 2px solid var(--ui-primary);
	outline-offset: 2px;
}
</style>
