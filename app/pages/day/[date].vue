<template>
	<div class="md:m-10">
		<div class="flex items-center justify-around">
			<button 
				class="p-2 hover:bg-elevated rounded-full transition-colors cursor-pointer"
				@click="previousDay"
			>
				<svg class="w-12 h-12" fill="none" stroke="currentColor" viewBox="0 0 24 24">
				<path stroke-linecap="round" stroke-linejoin="round" stroke-width="4" d="M15 19l-7-7 7-7" />
				</svg>
			</button>
			
			<div class="text-5xl font-semibold flex items-center flex-col text-center">
				{{ fomattedDate }}
			</div>
			
			<button 
				class="p-2 hover:bg-elevated rounded-full transition-colors cursor-pointer"
				@click="nextDay"
			>
				<svg class="w-12 h-12" fill="none" stroke="currentColor" viewBox="0 0 24 24">
				<path stroke-linecap="round" stroke-linejoin="round" stroke-width="4" d="M9 5l7 7-7 7" />
				</svg>
			</button>
		</div>
		<div class="flex justify-center p-3">
			<UPopover>
					<UButton class="cursor-pointer" label="Calendar" size="xl" color="neutral" variant="subtle" icon="i-heroicons:calendar" />
					<template #content>
						<div class="w-80 p-5">
							<!-- @vue-ignore -->
							<UCalendar v-model="calendar" />
						</div>
					</template>
				</UPopover>
		</div>
		<div v-if="status === 'success' && data != null">
			<div class="flex gap-2 flex-wrap justify-center">
				<div v-for="goal in data.goalStatuses" :key="goal.name" class="flex flex-col items-center">
					<div :style="{ borderColor: goal.color }" class="md:p-2 rounded-xl border-4 md:m-3">
						<div class="flex items-center justify-between gap-1">
							<div class="flex flex-col p-1 md:min-w-45 min-w-25">
								<div class="lg:text-4xl md:text-xl text-lg font-bold text-center" :style="'color: ' + goal.color">
									{{ goal.name }}
								</div>
								<div class="flex justify-around items-center">
									<div class="md:text-2xl text-sm font-bold">
										{{ goal.formattedDuration }}
									</div>
									<div>
										<template v-if="goal.status === 'complete'">
											<Icon name="i-heroicons:check" :size="iconSize" style="color: greenyellow"/>
										</template>
										<template v-if="goal.status === 'incomplete'">
											<Icon name="i-heroicons:minus" :size="iconSize"/>
										</template>
										<template v-if="goal.status === 'over' || goal.status === 'fail'">
											<Icon name="i-heroicons:x-mark" :size="iconSize" style="color: red"/>
										</template>
									</div>
								</div>
							</div>
						</div>
					</div>
				</div>
			</div>
			<div class="flex flex-col md:flex-row items-center justify-center py-4 gap-20">
				<div class="flex flex-col items-center justify-center space-y-2">
					<ProgressCircle
						:value="Math.floor(data.dayPercentage)"
						:size="200"
						:stroke-width="12"
						:text-size="'25'"
						:show-label="false"
					/>
					<span class="text-center md:text-2xl text-lg font-bold">Goal Progress</span>
				</div>
				<div class="hidden md:block">
					<CategoryDistribution
						:primary-value="'Time Tracked: ' + formatDuration(timeTracked)"
						:gap="2"
						:categories="goalCategories"
						:trend="timeTrackedTrend"
						legend-class="mt-4"
						class=""
					/>
				</div>
			</div>
			<div
				style="
					display: flex;
					justify-content: space-around;
					align-items: center;
				"
				class="p-5"
			>
				<DonutChart
					:data="chartData.dataset"
					:categories="chartData.labels"
					:height="doughnutSize"
					:legend-position="LegendPosition.BottomCenter"
					:hide-legend="false"
					:radius="0"
					:arc-width="40"
					:type="DonutType.Full"
					:pad-angle="0.02"
				>
					<template #tooltip="{ values }">
						<div class="flex items-center gap-2">
							<div
								class="size-3 rounded-full"
								:style="{
									backgroundColor: getCategoryColor(values?.label)
								}"
							/>
							<div v-if="values">
								{{ values?.label ?? '' }}: {{ formatDuration((values[values?.label] ?? 0) * 3600) }}
							</div>
						</div>
					</template>
					<div v-if="doughnutSize > 300" class="text-center font-bold md:text-lg text-xs">
						Buckets
					</div>
				</DonutChart>
			</div>
			<ClientOnly>
				<EntryList :date="dateString" />
			</ClientOnly>
		</div>

		<div v-else>
			<div v-if="status === 'pending'">Loading...</div>
			<div v-else>Error</div>
		</div>
	</div>
</template>

<script lang="ts" setup>
import { CalendarDate } from "@internationalized/date";
import { DateTime } from "luxon";
import type { dataGoalStatusType } from "~~/shared/types/dataGoalStatus.interface";
import type { dataTimeEntryType } from "~~/shared/types/dataTimeEntry.interface";

const route = useRoute();
const dateString = route.params.date as string;

const [year, month, day] = dateString.split("-").map(Number);
if (year == undefined || month == undefined || day == undefined) {
	navigateTo("/dashboard");
}

const calendar = ref(new CalendarDate(year!, month!, day!));

const { width } = useWindowSize();

const iconSize = computed(() => (width.value > 768 ? 50 : 25));
const doughnutSize = computed(() => (width.value > 768 ? 325 : 150));

watch(calendar, (newCalendar, _oldCalendar) => {
	navigateTo(
		`/day/${newCalendar.year}-${newCalendar.month}-${newCalendar.day}`,
	);
});

const fomattedDate = DateTime.fromObject({ year, month, day }).toLocaleString(
	DateTime.DATE_HUGE,
);

const previousDay = () => {
	const currentLuxonDate = DateTime.fromObject({ year, month, day });
	const previousLuxonDate = currentLuxonDate.minus({ days: 1 });
	navigateTo(`/day/${previousLuxonDate.year}-${previousLuxonDate.month}-${previousLuxonDate.day}`);
};
const nextDay = () => {
	const currentLuxonDate = DateTime.fromObject({ year, month, day });
	const nextLuxonDate = currentLuxonDate.plus({ days: 1 });
	navigateTo(`/day/${nextLuxonDate.year}-${nextLuxonDate.month}-${nextLuxonDate.day}`);
};

const { watchFetchError } = useApi();
const {
	data: data,
	status,
	error: dayError,
} = await useFetch<{
    entries: dataTimeEntryType[];
    goalStatuses: dataGoalStatusType[];
    dayPercentage: number;
}>("/api/composite/day", {
	params: {
		date: dateString,
	},
});
watchFetchError(dayError, "Couldn't load day");

const timeTracked = computed(() => {
	if (data.value == null) return 0;
	let timeTracked = 0;
	for (const entry of data.value.entries) {
		timeTracked += entry.end_time - entry.start_time;
	}
	return timeTracked;
});


const chartData = computed(() => {
	const defaultData = {
		labels: {
			'default': {
				name: 'Default Label',
				color: '#FFFFFF',
			},
		},
		dataset: [
			0
		],
	};

	if (data.value == null) return defaultData;

	const aggregatedMap = new Map<string, { value: number, color: string }>();

	for (const entry of data.value.entries) {
		const currentValue = aggregatedMap.get(entry.time_bucket_code ?? "") || {
			value: 0,
			color: entry.time_bucket_color ?? "#FFFFFF",
		};
		currentValue.value += entry.end_time - entry.start_time;
		aggregatedMap.set(entry.time_bucket_code ?? "", currentValue);
	}

	const result = Array.from(aggregatedMap.entries()).map(([label, value]) => ({
		label,
		value,
	}));

	result.sort((a, b) => b.value.value - a.value.value);
	const chartData = [];

	for (const entry of result) {
		chartData.push(Math.round(entry.value.value / 36) / 100);
	}

	const labels: Record<string, BulletLegendItemInterface> = Object.fromEntries(
		result.map((entry) => [entry.label, { 
			name: entry.label, 
			color: entry.value.color
		}])
	);

	return {
		labels: labels,
		dataset: chartData,
	};
});

const goalCategories = computed(() => {
	if (data.value == null) return [];

	let totalDuration = 0;
	for (const goal of data.value.goalStatuses) {
		totalDuration += goal.duration;
	}

	return data.value.goalStatuses.toSorted((a, b) => b.duration - a.duration).map((goal) => ({
		label: goal.name,
		percentage: Math.round((goal.duration / totalDuration) * 100),
		color: goal.color,
		value: formatDuration(goal.duration) ?? "0",
	}));
});

const timeTrackedTrend = computed(() => {
	return {
		value: "",
		direction: "up" as const,
	};
	return {
		value: formatDuration(timeTracked.value) ?? "",
		direction: "up" as const,
	};
});

function getCategoryColor(label?: string | string[]) {
  const color = Object.values(chartData.value.labels).find(c => c.name === label)?.color
  return Array.isArray(color) ? color[0] : color
}

</script>

<style>
:root {
  --vis-donut-background-color: transparent !important;
  --vis-tooltip-box-shadow: 0 4px 6px -1px rgb(0 0 0 / 0.1), 0 2px 4px -2px rgb(0 0 0 / 0.1) !important;
  --vis-tooltip-border-radius: 8px !important;
  --vis-tooltip-border-color: var(--ui-border) !important;
  --vis-tooltip-background-color: var(--ui-bg) !important;
  --vis-tooltip-text-color: var(--ui-text) !important;
  --vis-tooltip-divider: var(--ui-border) !important;
}
</style>