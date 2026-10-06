<template>
	<div class="panel overflow-hidden">
		<div class="catalog-grid px-3 py-1.5 text-xs text-muted border-b border-default" aria-hidden="true">
			<span />
			<span>Code</span>
			<span>Name</span>
			<span>Colour</span>
			<span />
		</div>
		<ul v-if="buckets && buckets.length > 0" class="divide-y divide-muted">
			<li v-for="bucket in buckets" :key="bucket.Id">
				<NuxtLink :to="`/bucket/${bucket.Id}`" class="catalog-grid items-center px-3 py-2 hover:bg-elevated focus-ring transition-colors motion-reduce:transition-none" :aria-label="`Edit bucket ${bucket.Name}`">
					<span class="size-3 rounded-sm shrink-0" :style="{ backgroundColor: bucket.Color }" aria-hidden="true" />
					<span class="readout text-sm font-semibold" :style="{ color: bucket.Color }">{{ bucket.Code }}</span>
					<span class="text-sm text-highlighted truncate">{{ bucket.Name }}</span>
					<span class="readout text-xs text-muted">{{ bucket.Color }}</span>
					<UIcon name="i-lucide-chevron-right" class="size-4 text-dimmed justify-self-end" aria-hidden="true" />
				</NuxtLink>
			</li>
		</ul>
		<p v-else-if="buckets" class="px-3 py-6 text-sm text-muted text-center">No buckets yet.</p>
	</div>
</template>

<script setup lang="ts">
import type { Bucket } from "~~/shared/types/service/Bucket";

const { watchFetchError } = useApi();
const { data: buckets, error: bucketsError } = useFetch<Bucket[]>("/api/bucket/all");
watchFetchError(bucketsError, "Couldn't load buckets");
</script>

<style scoped>
.catalog-grid {
	display: grid;
	grid-template-columns: 1rem 5rem minmax(8rem, 1fr) 6rem 1.5rem;
	column-gap: 0.75rem;
}
</style>
