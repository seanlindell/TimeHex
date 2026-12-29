<template>
	<ul class="space-y-3">
		<li v-for="bucket in buckets" :key="bucket.id" class="grid grid-cols-[3.75rem_minmax(0,1fr)_4.25rem] items-center gap-x-3">
			<BucketCode :code="bucket.code" :color="bucket.color" size="sm" class="justify-self-stretch" />
			<span class="flex flex-col gap-1 min-w-0">
				<span class="text-sm font-semibold truncate">{{ bucket.name }}</span>
				<span class="h-2 rounded-full bg-accented overflow-hidden" aria-hidden="true"><span class="swatch block h-full rounded-full" :style="{ width: `${(bucket.seconds / largest) * 100}%`, backgroundColor: bucket.color }" /></span>
			</span>
			<span class="text-right tabular-nums leading-tight">
				<span class="block text-sm font-semibold text-highlighted">{{ formatHoursMinutes(bucket.seconds) }}</span>
				<span class="block text-xs text-muted">{{ Math.round((bucket.seconds / total) * 100) }}%</span>
			</span>
		</li>
	</ul>
</template>

<script setup lang="ts">
const props = defineProps<{ buckets: { id: string; code: string; name: string; color: string; seconds: number }[] }>();

const largest = computed(() => Math.max(1, ...props.buckets.map((bucket) => bucket.seconds)));
const total = computed(() => Math.max(1, props.buckets.reduce((sum, bucket) => sum + bucket.seconds, 0)));
</script>
