<template>
	<!-- The numbers behind the chart, which on its own gives them up only to a pointer. The rows carry its colours, so it needs no legend. -->
	<div class="min-w-0">
		<table class="w-full text-left tabular-nums">
			<caption class="sr-only">Time per {{ unit }}</caption>
			<thead class="text-xs text-muted">
				<tr>
					<th scope="col" class="font-medium pb-1 first-letter:uppercase">{{ unit }}</th>
					<th scope="col" class="font-medium pb-1 pl-3 text-right">Time</th>
					<th scope="col" class="font-medium pb-1 pl-3 text-right">Share</th>
				</tr>
			</thead>
			<tbody>
				<tr v-for="category in shown" :key="category.Label" class="align-bottom">
					<th scope="row" class="w-full py-1.5 font-medium">
						<span class="flex items-baseline gap-x-2 leading-tight mb-1.5">
							<span v-if="category.Name" class="ink font-extrabold shrink-0" :style="{ '--ink': category.Color }">{{ category.Label }}</span>
							<span v-else class="text-highlighted wrap-anywhere">{{ category.Label }}</span>{{ " " }}
							<span v-if="category.Name" class="text-sm text-muted line-clamp-1 wrap-anywhere">{{ category.Name }}</span>
						</span>
						<!-- Against the longest, so the bars compare with each other. -->
						<span class="block h-2 rounded-full bg-accented overflow-hidden" aria-hidden="true">
							<span class="swatch block h-full rounded-full" :style="{ width: `${(category.Seconds / largest) * 100}%`, backgroundColor: category.Color }" />
						</span>
					</th>
					<td class="py-1 pl-4 text-right font-bold text-highlighted leading-none">{{ formatDuration(category.Seconds) }}</td>
					<td class="py-1 pl-4 text-right text-sm text-muted leading-none">{{ share(category.Seconds) }}</td>
				</tr>
			</tbody>
		</table>
		<UButton
			v-if="categories.length > LIMIT"
			color="neutral"
			variant="ghost"
			class="mt-1 -ml-2.5 cursor-pointer"
			:icon="expanded ? 'i-lucide-chevron-up' : 'i-lucide-chevron-down'"
			:aria-expanded="expanded"
			@click="expanded = !expanded"
		>{{ expanded ? "Show fewer" : `Show all ${categories.length} ${unit}s` }}</UButton>
		<p v-if="unit === 'tag'" class="mt-2 text-sm text-muted">An entry with several tags counts toward each of them.</p>
	</div>
</template>

<script setup lang="ts">
import type { ChartCategory } from "~~/shared/types/view/ChartCategory";

const props = defineProps<{
	categories: ChartCategory[];
	/** What one row is: a bucket, a tag, a day… */
	unit: string;
	/** The query's whole duration, which each share is a part of. */
	total: number;
}>();

/** Past this many rows (days, mostly) the rest wait behind a button. */
const LIMIT = 10;
const expanded = ref(false);
watch(() => props.unit, () => { expanded.value = false; });

const shown = computed(() => (expanded.value ? props.categories : props.categories.slice(0, LIMIT)));
const largest = computed(() => Math.max(1, ...props.categories.map((category) => category.Seconds)));

function share(seconds: number) {
	const percent = props.total > 0 ? (seconds / props.total) * 100 : 0;
	return percent > 0 && percent < 1 ? "<1%" : `${Math.round(percent)}%`;
}
</script>
