<template>
	<div>
		<PageHeader :title="fomattedDate" :subtitle="relativeLabel">
			<template #action>
				<UButton :to="{ path: '/entry' }" size="lg" icon="i-lucide-plus">Add entry</UButton>
			</template>
		</PageHeader>

		<div class="flex items-center gap-2 mb-6">
			<UButton color="neutral" variant="outline" size="lg" icon="i-lucide-chevron-left" square aria-label="Previous day" @click="previousDay" />
			<UButton color="neutral" variant="outline" size="lg" icon="i-lucide-chevron-right" square aria-label="Next day" @click="nextDay" />
			<UPopover>
				<UButton color="neutral" variant="outline" size="lg" icon="i-lucide-calendar" label="Pick a day" />
				<template #content>
					<div class="w-80 p-4">
						<!-- @vue-ignore -->
						<UCalendar v-model="calendar" />
					</div>
				</template>
			</UPopover>
		</div>

		<div v-if="status === 'success' && data != null">
			<div class="grid gap-3 md:gap-4 lg:grid-cols-2">
			<section class="surface min-w-0 p-5 md:p-6" aria-labelledby="day-composition-heading">
				<h2 id="day-composition-heading" class="text-lg font-semibold text-highlighted mb-4">Where the day went</h2>
				<div class="flex flex-col sm:flex-row items-center gap-6">
				<ClientOnly>
					<ChartsDurationDonutChart :categories="chartCategories" :size="donutSize" :arc-width="26" :hide-legend="true">
						<div class="flex flex-col items-center">
							<span class="text-3xl md:text-4xl font-semibold tabular tracking-tight text-highlighted leading-none">{{ Math.floor(data.dayPercentage) }}%</span>
							<span class="text-xs text-muted font-medium mt-1">of goals</span>
							<span class="text-sm font-semibold tabular text-default mt-2">{{ formatDuration(timeTracked) }}</span>
							<span class="text-[11px] text-muted">tracked</span>
						</div>
					</ChartsDurationDonutChart>
					<template #fallback>
						<div :style="{ width: `${donutSize}px`, height: `${donutSize}px` }" />
					</template>
				</ClientOnly>

				<ul v-if="chartCategories.length > 0" class="flex w-full min-w-0 flex-col gap-2">
					<li v-for="category in chartCategories" :key="category.Label" class="flex items-center gap-2 rounded-full border border-default pl-3 pr-4 h-9 text-sm">
						<span class="size-2.5 rounded-full shrink-0" :style="{ backgroundColor: category.Color }" aria-hidden="true" />
						<span class="font-medium text-default">{{ category.Label }}</span>
						<span class="ml-auto text-muted tabular">{{ formatDuration(category.Seconds) }}</span>
					</li>
				</ul>
				<p v-else class="text-sm text-muted">Nothing tracked on this day.</p>
				</div>
			</section>

			<section class="surface min-w-0 p-5 md:p-6 flex flex-col" aria-labelledby="day-goals-heading">
				<div class="flex items-center justify-between gap-3 mb-2">
					<h2 id="day-goals-heading" class="text-lg font-semibold text-highlighted">Goals</h2>
					<UButton
						:to="{ path: '/goaloverride', query: { date: isoDate } }"
						color="neutral"
						variant="outline"
						size="sm"
						icon="i-lucide-sliders-horizontal"
					>
						Goal override
					</UButton>
				</div>
				<div v-if="data.goalStatuses.length > 0" class="flex flex-1 items-center gap-1 overflow-x-auto pb-1">
					<GoalJar v-for="goal in data.goalStatuses" :key="goal.goalId" :goal="goal" />
				</div>
				<p v-else class="flex-1 text-sm text-muted">No goals applied to this day.</p>
			</section>
			</div>

			<div class="mt-8">
				<ClientOnly>
					<EntryList :date="dateString" />
				</ClientOnly>
			</div>
		</div>

		<div v-else class="surface p-6 text-center text-sm text-muted">
			<span v-if="status === 'pending'">Loading…</span>
			<span v-else>Couldn't load this day.</span>
		</div>
	</div>
</template>

<script lang="ts" setup>
import { CalendarDate } from "@internationalized/date";
import { DateTime } from "luxon";
import type { dataGoalStatusType } from "~~/shared/types/dataGoalStatus.interface";
import type { dataTimeEntryType } from "~~/shared/types/dataTimeEntry.interface";
import type { ChartCategory } from "~~/shared/types/view/ChartCategory";

const route = useRoute();
const dateString = route.params.date as string;

const [year, month, day] = dateString.split("-").map(Number);
if (year == undefined || month == undefined || day == undefined) {
	navigateTo("/dashboard");
}

const calendar = ref(new CalendarDate(year!, month!, day!));

// One size at every width: a size read off the window differs between the
// server, which has none, and a phone — and hydration keeps the server's.
const donutSize = 208;

// The route date may be unpadded (e.g. 2026-7-2); the override form needs ISO.
const isoDate = DateTime.fromObject({ year, month, day }).toISODate() ?? undefined;

watch(calendar, (newCalendar, _oldCalendar) => {
	navigateTo(
		`/day/${newCalendar.year}-${newCalendar.month}-${newCalendar.day}`,
	);
});

const fomattedDate = DateTime.fromObject({ year, month, day }).toFormat("cccc, LLLL d");

// "Today" is the account's day, not the device's — see useAccountTimezone.
const { todayDateString } = useAccountTimezone();
const relativeLabel = computed(() => {
	const page = DateTime.fromObject({ year, month, day });
	const today = DateTime.fromISO(todayDateString.value);
	const difference = Math.round(page.diff(today, "days").days);
	if (difference === 0) return "Today";
	if (difference === -1) return "Yesterday";
	if (difference === 1) return "Tomorrow";
	return page.toFormat("yyyy");
});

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

const chartCategories = computed<ChartCategory[]>(() => {
	if (data.value == null) return [];

	const aggregatedMap = new Map<string, { value: number, color: string }>();

	for (const entry of data.value.entries) {
		const currentValue = aggregatedMap.get(entry.time_bucket_code ?? "") || {
			value: 0,
			color: entry.time_bucket_color ?? "#5f7a70",
		};
		currentValue.value += entry.end_time - entry.start_time;
		aggregatedMap.set(entry.time_bucket_code ?? "", currentValue);
	}

	const result = Array.from(aggregatedMap.entries()).map(([label, value]) => ({
		label,
		value,
	}));

	result.sort((a, b) => b.value.value - a.value.value);

	return result.map((entry) => ({
		Label: entry.label,
		Color: entry.value.color,
		Seconds: entry.value.value,
	}));
});
</script>
