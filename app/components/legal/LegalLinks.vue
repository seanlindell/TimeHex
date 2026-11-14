<template>
	<nav aria-label="Legal">
		<ul class="flex flex-wrap justify-center gap-x-6 gap-y-2 text-sm">
			<li v-for="page in legalPages" :key="page.to">
				<NuxtLink
					:to="page.to"
					class="text-gray-700 dark:text-gray-300 underline-offset-4 hover:underline aria-[current=page]:font-semibold rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
				>
					{{ page.label }}
				</NuxtLink>
			</li>
		</ul>
	</nav>
</template>

<script lang="ts" setup>
// The footer links to the public legal pages. The landing and pricing pages
// (#123) are meant to reuse it, so the routes stay in one list (`legalPages`).
</script>
