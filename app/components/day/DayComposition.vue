<template>
	<div>
		<div class="flex items-baseline justify-between gap-3">
			<span class="display text-xl font-semibold text-highlighted">{{ formatHoursMinutes(total) }}</span>
			<span class="text-sm text-muted">tracked</span>
		</div>

		<div v-if="segments.length" class="mt-3 flex h-3 w-full gap-px overflow-hidden rounded-full" aria-hidden="true">
			<div
				v-for="segment in segments"
				:key="segment.key"
				:style="{ width: `${(segment.seconds / total) * 100}%`, backgroundColor: segment.color }"
				:title="`${segment.name}: ${formatHoursMinutes(segment.seconds)}`"
			/>
		</div>
		<p v-else class="mt-3 text-sm text-muted">Nothing tracked yet.</p>

		<ul v-if="segments.length" class="mt-3 divide-y divide-muted">
			<li v-for="segment in segments" :key="segment.key" class="flex items-center gap-2.5 py-1 text-sm">
				<span class="size-2.5 shrink-0 rounded-[3px]" :style="{ backgroundColor: segment.color }" aria-hidden="true" />
				<span class="w-10 shrink-0 font-semibold" :style="{ color: segment.color }">{{ segment.code }}</span>
				<span class="min-w-0 flex-1 truncate text-highlighted">{{ segment.name }}</span>
				<span class="shrink-0 tabular-nums text-highlighted">{{ formatHoursMinutes(segment.seconds) }}</span>
				<span class="w-10 shrink-0 text-right tabular-nums text-muted">{{ Math.round((segment.seconds / total) * 100) }}%</span>
			</li>
		</ul>
	</div>
</template>

<script setup lang="ts">
export interface CompositionSegment {
	key: string;
	code: string;
	name: string;
	color: string;
	seconds: number;
}

// The day's buckets as one stacked bar plus a legend — the share of the day
// each bucket took, largest first.
const props = defineProps<{ segments: CompositionSegment[] }>();

const total = computed(() => props.segments.reduce((sum, segment) => sum + segment.seconds, 0));
</script>
