<template>
	<nav aria-label="Legal">
		<ul class="flex flex-wrap justify-center gap-x-6 gap-y-2 text-sm">
			<li v-for="page in legalPages" :key="page.to">
				<NuxtLink
					:to="legalPageTarget(page.to, Boolean(appView))"
					class="text-muted hover:text-highlighted underline-offset-4 hover:underline aria-[current=page]:font-semibold aria-[current=page]:text-primary rounded-sm transition-colors motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
				>
					{{ page.label }}
				</NuxtLink>
			</li>
		</ul>
	</nav>
</template>

<script lang="ts" setup>
// The footer links to the public legal pages. PublicFooter shows it
// on every public page, so the routes stay in one list (`legalPages`).
defineProps<{
	/** Keeps legal links in the app view (`?app=1`, #401) when opened from an app. */
	appView?: boolean;
}>();
</script>
