<template>
	<div class="flex flex-col gap-4">
		<div class="flex flex-wrap items-center justify-between gap-3">
			<div class="flex items-center gap-2 min-w-0">
				<UButton icon="i-lucide-chevron-left" color="neutral" variant="outline" size="sm" square aria-label="Previous day" @click="previousDay" />
				<h1 class="text-xl font-semibold leading-tight truncate">{{ formattedDate }}</h1>
				<UButton icon="i-lucide-chevron-right" color="neutral" variant="outline" size="sm" square aria-label="Next day" @click="nextDay" />
			</div>
			<div class="flex items-center gap-2">
				<UPopover>
					<UButton label="Calendar" size="sm" color="neutral" variant="outline" icon="i-lucide-calendar" />
					<template #content>
						<div class="p-3">
							<!-- @vue-ignore -->
							<UCalendar v-model="calendar" />
						</div>
					</template>
				</UPopover>
				<UButton
					:to="{ path: '/goaloverride', query: { date: isoDate } }"
					label="Goal override"
					size="sm"
					color="neutral"
					variant="outline"
					icon="i-lucide-sliders-horizontal"
				/>
			</div>
		</div>

		<template v-if="status === 'success' && data != null">
			<section class="panel p-3" aria-labelledby="day-hours-title">
				<div class="flex items-baseline justify-between gap-2 mb-2">
					<h2 id="day-hours-title" class="text-sm font-semibold">Activity by hour</h2>
					<span class="readout text-sm text-muted">{{ formatDuration(timeTracked) }} tracked</span>
				</div>
				<CockpitHourStrip :entries="data.entries" :day-start="dayStartSeconds" />
			</section>

			<div class="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_240px]">
				<section class="panel p-3" aria-labelledby="day-goals-title">
					<h2 id="day-goals-title" class="text-sm font-semibold mb-3">Goals</h2>
					<div v-if="data.goalStatuses.length > 0" class="grid grid-cols-1 gap-x-6 gap-y-4 sm:grid-cols-2">
						<CockpitGoalGauge v-for="goal in data.goalStatuses" :key="goal.goalId" :goal="goal" />
					</div>
					<p v-else class="text-sm text-muted">No goals applied to this day.</p>
				</section>

				<section class="panel p-3 flex flex-col items-center justify-center gap-1" aria-labelledby="day-pct-title">
					<h2 id="day-pct-title" class="text-sm font-semibold self-start">Day</h2>
					<CockpitRadialGauge :value="Math.floor(data.dayPercentage)" :size="150" :stroke="10" label="of goals" />
					<span class="readout text-sm text-muted">{{ goalsMet }}<span class="text-dimmed">/{{ data.goalStatuses.length }}</span> <span class="ui-text">goals met</span></span>
				</section>
			</div>

			<section class="panel p-3" aria-labelledby="day-mix-title">
				<h2 id="day-mix-title" class="text-sm font-semibold mb-2">Composition</h2>
				<CockpitCompositionBar v-if="chartCategories.length > 0" :categories="chartCategories" />
				<p v-else class="text-sm text-muted">No time tracked.</p>
			</section>

			<section class="panel p-3" aria-labelledby="day-log-title">
				<h2 id="day-log-title" class="text-sm font-semibold mb-2">Log</h2>
				<ClientOnly>
					<EntryList :date="dateString" />
				</ClientOnly>
			</section>
		</template>

		<div v-else class="panel p-6 text-sm text-muted text-center">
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

// The route date may be unpadded (e.g. 2026-7-2); the override form needs ISO.
const isoDate = DateTime.fromObject({ year, month, day }).toISODate() ?? undefined;

watch(calendar, (newCalendar, _oldCalendar) => {
	navigateTo(
		`/day/${newCalendar.year}-${newCalendar.month}-${newCalendar.day}`,
	);
});

const formattedDate = DateTime.fromObject({ year, month, day }).toFormat("cccc, d LLLL yyyy");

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

// The hour strip slices the day at the account's midnight — see useAccountTimezone.
const { fromObject } = useAccountTimezone();
const dayStartSeconds = computed(() => fromObject({ year, month, day }).toSeconds());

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

const goalsMet = computed(() => (data.value?.goalStatuses ?? []).filter((goal) => goal.status === "complete").length);

const chartCategories = computed<ChartCategory[]>(() => {
	if (data.value == null) return [];

	const aggregatedMap = new Map<string, { value: number, color: string }>();

	for (const entry of data.value.entries) {
		const currentValue = aggregatedMap.get(entry.time_bucket_code ?? "") || {
			value: 0,
			color: entry.time_bucket_color ?? "#8fa3a0",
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
