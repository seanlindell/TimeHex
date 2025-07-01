<template>
	<NuxtLink to="/"><UButton class="m-5">Home</UButton></NuxtLink>
	<UPopover>
		<UButton class="m-5" label="Calendar" color="neutral" variant="subtle" />

		<template v-slot:content>
			<UCard class="w-80">
				<!-- @vue-ignore -->
				<UCalendar v-model="calendar" />
			</UCard>
		</template>
	</UPopover>

	<UCard class="m-10">
		<template v-slot:header>
			<span class="text-2xl font-bold">{{ fomattedDate }}</span>
		</template>
		<div v-if="status === 'success'">
			<div
				style="
					display: flex;
					justify-content: space-around;
					align-items: center;
				"
			>
				<span style="text-align: center">
					Goal Progress: {{ data.dayPercentage.toFixed(2) }}%
				</span>
				<span style="text-align: center">
					Time Tracked: {{ timeTracked }}
				</span>
			</div>
			<div
				style="
					display: flex;
					justify-content: space-around;
					align-items: center;
					flex-wrap: wrap;
				"
			>
				<div
					v-for="goal in data.goalStatuses"
					:key="goal.name"
					style="
						display: flex;
						flex-direction: column;
						align-items: center;
						flex-wrap: wrap;
					"
				>
					<div :style="{ color: goal.color }" class="m-2">
						{{ goal.name }}
					</div>
					<div class="m-2">
						<template v-if="goal.status === 'complete'"
							><UIcon
								name="i-heroicons:check"
								class="size-8"
								style="color: greenyellow"
						/></template>
						<template v-if="goal.status === 'incomplete'"
							><UIcon name="i-heroicons:minus" class="size-8"
						/></template>
						<template v-if="goal.status === 'over'"
							><UIcon
								name="i-heroicons:x-mark"
								class="size-8"
								style="color: red"
						/></template>
						<template v-if="goal.status === 'fail'"
							><UIcon
								name="i-heroicons:x-mark"
								class="size-8"
								style="color: red"
						/></template>
					</div>
					<div class="m-2">
						{{ goal.formattedDuration }}
					</div>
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
				<DayDoughnutChart :data="chartData" />
			</div>
			<ClientOnly>
				<TimeEntryList :date="dateString" />
			</ClientOnly>
		</div>

		<div v-else>
			<div v-if="status === 'pending'">Loading...</div>
			<div v-else>Error</div>
		</div>
	</UCard>
</template>

<script lang="ts" setup>
import { CalendarDate } from "@internationalized/date";
import { DateTime } from "luxon";

const route = useRoute();
const dateString = route.params.date as string;

const [year, month, day] = dateString.split("-").map(Number);
const calendar = ref(new CalendarDate(year, month, day));

watch(calendar, (newCalendar, oldCalendar) => {
	navigateTo(
		`/day/${newCalendar.year}-${newCalendar.month}-${newCalendar.day}`,
	);
});

const fomattedDate = DateTime.fromObject({ year, month, day }).toLocaleString(
	DateTime.DATE_HUGE,
);

const {
	data: data,
	status,
	refresh,
} = await useFetch<any>("/api/composite/day", {
	params: {
		date: dateString,
	},
});

// const goalPercentage = computed(() => {
// 	if (data.value == null || data.value.goalStatuses.length === 0) return 0;
// 	let completedGoals = 0;
// 	for (const goal of data.value.goalStatuses) {
// 		if (goal.complete) {
// 			completedGoals++;
// 		} else {
// 			if (goal.max != null && goal.duration > goal.max && goal.max > 0) {
// 				completedGoals -= (goal.duration - goal.max) / goal.max;
// 			} else if (goal.min != null && goal.duration < goal.min && goal.min > 0) {
// 				completedGoals += goal.duration / goal.min;
// 			}
// 		}
// 	}
// 	return (completedGoals / data.value.goalStatuses.length) * 100;
// });

const timeTracked = computed(() => {
	if (data.value == null) return 0;
	let timeTracked = 0;
	for (const entry of data.value.entries) {
		timeTracked += entry.end_time - entry.start_time;
	}
	return formatDuration(timeTracked);
});

const chartData = computed(() => {
	const defaultData = {
		labels: [""],
		datasets: [
			{
				backgroundColor: ["#FFFFFF"],
				data: [0],
			},
		],
	};

	if (data.value == null) return defaultData;

	const aggregatedMap = new Map<string, any>();

	for (const entry of data.value.entries) {
		let currentValue = aggregatedMap.get(entry.time_bucket_code) || {
			value: 0,
			color: entry.time_bucket_color,
		};
		currentValue.value += entry.end_time - entry.start_time;
		aggregatedMap.set(entry.time_bucket_code, currentValue);
	}

	const result = Array.from(aggregatedMap.entries()).map(([label, value]) => ({
		label,
		value,
	}));

	result.sort((a, b) => b.value.value - a.value.value);

	const labels = [];
	const backgroundColors = [];
	const chartData = [];

	for (const entry of result) {
		labels.push(entry.label);
		backgroundColors.push(entry.value.color);
		chartData.push(entry.value.value / 3600);
	}

	return {
		labels: labels,
		datasets: [
			{
				backgroundColor: backgroundColors,
				data: chartData,
			},
		],
	};
});
</script>

<style></style>
