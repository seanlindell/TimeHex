<template>
	<div>
		<ol class="grid grid-cols-[repeat(24,minmax(0,1fr))] gap-px items-end h-16" aria-label="Minutes tracked per hour">
			<li v-for="hour in hours" :key="hour.index" class="relative h-full flex items-end">
				<div
					class="w-full rounded-t-[2px] transition-[height] duration-300 motion-reduce:transition-none"
					:class="hour.minutes === 0 ? 'bg-accented' : ''"
					:style="{ height: `${Math.max(hour.minutes === 0 ? 3 : 6, (hour.minutes / 60) * 100)}%`, backgroundColor: hour.minutes > 0 ? hour.color : undefined }"
					aria-hidden="true"
				/>
				<span class="sr-only">{{ hour.label }}: {{ hour.minutes }} minutes{{ hour.bucket ? `, mostly ${hour.bucket}` : "" }}</span>
			</li>
		</ol>
		<div class="grid grid-cols-[repeat(24,minmax(0,1fr))] mt-1 readout text-[10px] text-muted leading-none" aria-hidden="true">
			<span v-for="hour in hours" :key="hour.index" class="col-span-1">{{ hour.index % 6 === 0 ? hour.label : "" }}</span>
		</div>
	</div>
</template>

<script setup lang="ts">
import type { dataTimeEntryType } from "~~/shared/types/dataTimeEntry.interface";

/**
 * A 24-bar strip of the day: each bar is the minutes tracked in that hour,
 * painted in the colour of the bucket that took most of it. Computed on the
 * client from the day's entries; an entry that runs across several hours is
 * split between them.
 */
const props = defineProps<{
	entries: dataTimeEntryType[];
	/** Unix seconds at the day's midnight in the account's zone. */
	dayStart: number;
}>();

type HourSummary = {
	index: number;
	label: string;
	minutes: number;
	color: string;
	bucket: string | null;
};

const hours = computed<HourSummary[]>(() => {
	const perHour = Array.from({ length: 24 }, () => new Map<string, { seconds: number; color: string }>());

	for (const entry of props.entries) {
		const key = entry.time_bucket_code ?? "";
		const color = entry.time_bucket_color ?? "#8fa3a0";

		for (let hour = 0; hour < 24; hour++) {
			const slotStart = props.dayStart + hour * 3600;
			const slotEnd = slotStart + 3600;
			const overlap = Math.min(entry.end_time, slotEnd) - Math.max(entry.start_time, slotStart);
			if (overlap <= 0) continue;

			const bucket = perHour[hour]!.get(key) ?? { seconds: 0, color };
			bucket.seconds += overlap;
			perHour[hour]!.set(key, bucket);
		}
	}

	return perHour.map((buckets, index) => {
		let total = 0;
		let dominant: { key: string; seconds: number; color: string } | null = null;
		for (const [key, value] of buckets) {
			total += value.seconds;
			if (dominant == null || value.seconds > dominant.seconds) dominant = { key, ...value };
		}
		return {
			index,
			label: `${String(index).padStart(2, "0")}:00`,
			minutes: Math.min(60, Math.round(total / 60)),
			color: dominant?.color ?? "var(--ui-bg-accented)",
			bucket: dominant?.key ?? null,
		};
	});
});
</script>
