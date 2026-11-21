<template>
	<div class="md:m-10">
		<div class="flex items-center justify-around">
			<button 
				class="p-2 hover:bg-elevated rounded-full transition-colors cursor-pointer"
				aria-label="Previous day"
				@click="previousDay"
			>
				<Icon name="i-lucide-chevron-left" size="48" class="block" aria-hidden="true" />
			</button>
			
			<!-- Smaller below md: at 48px "Wednesday," plus the two arrows is wider than a phone, and the row cannot wrap a word. -->
			<h1 class="text-3xl md:text-5xl font-semibold flex items-center flex-col text-center">
				{{ fomattedDate }}
			</h1>
			
			<button 
				class="p-2 hover:bg-elevated rounded-full transition-colors cursor-pointer"
				aria-label="Next day"
				@click="nextDay"
			>
				<Icon name="i-lucide-chevron-right" size="48" class="block" aria-hidden="true" />
			</button>
		</div>
		<div class="flex justify-center p-3">
			<UPopover>
					<UButton class="cursor-pointer" label="Calendar" size="xl" color="neutral" variant="subtle" icon="i-lucide-calendar" />
					<template #content>
						<div class="w-80 p-5">
							<!-- @vue-ignore -->
							<UCalendar v-model="calendar" prevent-deselect />
						</div>
					</template>
				</UPopover>
		</div>
		<div v-if="status === 'success' && data != null">
			<div class="flex gap-2 flex-wrap justify-center">
				<GoalStatusBlock v-for="goal in data.goalStatuses" :key="goal.name" :goal="goal" />
			</div>
			<div class="flex justify-center py-3">
				<UButton
					:to="{ path: '/goaloverride', query: { date: isoDate } }"
					class="cursor-pointer"
					label="Create Goal Override"
					size="xl"
					color="neutral"
					variant="subtle"
					icon="i-lucide-sliders-horizontal"
				/>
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
				<!--
					Client-only: `doughnutSize` reads the window, which the server does not
					have, so the server would paint the desktop size and production hydration
					keeps a mismatched inline width — on a phone that is wider than the screen.
				-->
				<ClientOnly>
					<ChartsDurationDonutChart
						:categories="chartCategories"
						:size="doughnutSize"
						:arc-width="40"
					>
						<div v-if="doughnutSize > 300" class="text-center font-bold md:text-lg text-xs">
							Buckets
						</div>
					</ChartsDurationDonutChart>
					<template #fallback>
						<div :style="{ height: `${doughnutSize}px` }" />
					</template>
				</ClientOnly>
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
import nearestDayInZone from "~/utils/nearestDayInZone";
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

const { width } = useWindowSize();

const doughnutSize = computed(() => (width.value > 768 ? 325 : 150));

// The route date may be unpadded (e.g. 2026-7-2, from an old link or bookmark),
// so it is parsed by parts above. Everything this page links to uses the padded
// ISO form (2026-07-02), like the sidebar and the month calendar do, so one day
// has one URL.
//
// A day here is a calendar date, not an instant, so its arithmetic runs in
// UTC, which skips no day. In the browser's own zone a day that zone skipped
// becomes the next one: Pacific/Apia went from December 29, 2011 straight to
// December 31, so its December 30 would read as the 31st, and the arrows would
// step over it or stand still.
const currentDay = DateTime.fromObject({ year, month, day }, { zone: "utc" });
const isoDate = currentDay.toISODate() ?? undefined;

function goToDay(date: DateTime, options?: { replace?: boolean }) {
	const iso = date.toISODate();
	if (iso != null) navigateTo(`/day/${iso}`, options);
}

// The report is in the account's zone, which may itself have skipped a date,
// and the server reports such a date as the day after it. So a link to one
// (a bookmark, the month calendar, a pick in the calendar below) is replaced
// by the day the server shows, and the arrows step over it. The zone is known
// once the account's settings have loaded, so the replacing runs in the browser.
const { timezone } = useAccountTimezone();

onMounted(() => {
	watch(timezone, (zone) => {
		const shownDay = nearestDayInZone(currentDay, 1, zone);
		if (shownDay.toISODate() !== currentDay.toISODate()) goToDay(shownDay, { replace: true });
	}, { immediate: true });
});

watch(calendar, (newCalendar) => {
	// `prevent-deselect` keeps the calendar from clearing its value; guard anyway.
	if (newCalendar == null) return;
	goToDay(DateTime.fromObject({ year: newCalendar.year, month: newCalendar.month, day: newCalendar.day }, { zone: "utc" }));
});

const fomattedDate = currentDay.toLocaleString(DateTime.DATE_HUGE);

const previousDay = () => goToDay(nearestDayInZone(currentDay.minus({ days: 1 }), -1, timezone.value));
const nextDay = () => goToDay(nearestDayInZone(currentDay.plus({ days: 1 }), 1, timezone.value));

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

	return result.map((entry) => ({
		Label: entry.label,
		Color: entry.value.color,
		Seconds: entry.value.value,
	}));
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

</script>