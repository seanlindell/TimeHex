<template>
	<div class="min-h-screen bg-default flex flex-col">
		<PublicHeader v-if="!isAppView" />

		<article class="legal-body flex-1 w-full max-w-3xl mx-auto px-4 sm:px-6 py-10 md:py-14 space-y-6">
			<div class="space-y-2 pb-4 border-b border-default">
				<h1 class="display text-3xl sm:text-4xl md:text-5xl text-highlighted">{{ title }}</h1>
				<p class="text-sm text-muted">Last updated {{ legalDetails.lastUpdated }}</p>
			</div>
			<slot />
		</article>

		<PublicFooter :app-view="isAppView" />
	</div>
</template>

<script lang="ts" setup>
// The shell every public legal page shares: a heading, the date the policies
// last changed, the page's sections, and the legal links. Reachable without
// signing in, so it uses the public header (the default layout's header would
// send a guest to /login). In app view (`?app=1`, #401) the header is omitted
// so nothing reachable from the iOS or Android apps leads to pricing or signup.
const props = defineProps<{ title: string }>();
const { isAppView } = useLegalView();

useHead({ title: () => props.title });
</script>

<style scoped>
/* The sections arrive through the slot, so their typography is set here
   rather than on every element of four pages. Plain CSS over Nuxt UI's own
   tokens, so the link colour follows the contrast-adjusted primary. */
.legal-body :deep(h2) {
	font-size: var(--text-2xl);
	line-height: var(--text-2xl--line-height);
	font-weight: 700;
	letter-spacing: -0.025em;
	color: var(--ui-text-highlighted);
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
