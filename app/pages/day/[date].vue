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
				{{ formattedDate }}
			</h1>
			
			<button 
				class="p-2 hover:bg-elevated rounded-full transition-colors cursor-pointer"
				aria-label="Next day"
				@click="nextDay"
			>
				<Icon name="i-lucide-chevron-right" size="48" class="block" aria-hidden="true" />
			</button>
		</div>
		<div class="flex justify-center gap-3 p-3">
			<UButton
				:to="{ path: '/entry', query: { date: isoDate } }"
				class="cursor-pointer"
				label="Add entry"
				size="xl"
				icon="i-lucide-plus"
			/>
			<UPopover>
					<UButton class="cursor-pointer" label="Calendar" size="xl" color="neutral" variant="subtle" icon="i-lucide-calendar" />
					<template #content>
						<div class="w-[min(20rem,calc(100vw-1rem))] p-3 sm:p-5">
							<!-- @vue-ignore -->
							<UCalendar v-model="calendar" prevent-deselect />
						</div>
					</template>
				</UPopover>
		</div>
		<!-- Not `status === 'success'`: a refresh would then swap the page for "Loading..." and back, losing the scroll position and any open dialog. A failed load clears `data`. -->
		<div v-if="data != null">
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
			<!-- Side by side from lg: at md the sidebar leaves too little room for the card beside the circle. -->
			<div class="flex flex-col lg:flex-row items-center justify-center py-4 gap-10 lg:gap-20">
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
				<div class="hidden md:block min-w-0 max-w-full">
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
				ref="donutBox"
				style="
					display: flex;
					justify-content: space-around;
					align-items: center;
				"
				class="p-5"
			>
				<!--
					Client-only: the chart needs its size as a number, and the server cannot
					know the width it is for. The placeholder is sized by the same breakpoint
					and capped at this box's width in CSS, as the chart is (useDonutSize), so
					the server and the browser render it alike (#246); a size read from the
					window in script would differ, and production hydration keeps the
					server's — on a phone, wider than the screen.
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
						<div class="aspect-square w-[150px] md:w-[325px] max-w-full min-w-[150px]" />
					</template>
				</ClientOnly>
			</div>
			<ClientOnly>
				<EntryList :date="isoDate" />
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
import type { ChartCategory } from "~~/shared/types/view/ChartCategory";

const route = useRoute();
const rawDate = route.params.date;
const dateString = typeof rawDate === "string" ? rawDate : "";

// The route date may be unpadded (e.g. 2026-7-2, from an old link or bookmark),
// so it is parsed by parts below. Everything this page links to and requests
// from the API uses the padded ISO form (2026-07-02), like the sidebar and the
// month calendar do, so one day has one URL.
function parseRouteDay(value: string): DateTime | null {
	const match = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(value);
	if (!match) return null;
	const year = Number(match[1]);
	const month = Number(match[2]);
	const day = Number(match[3]);
	// PostgreSQL `date` has no year zero (AD 1 is the earliest 4-digit year).
	if (year < 1) return null;
	// A day here is a calendar date, not an instant, so its arithmetic runs in
	// UTC, which skips no day. In the browser's own zone a day that zone skipped
	// becomes the next one: Pacific/Apia went from December 29, 2011 straight to
	// December 31, so its December 30 would read as the 31st, and the arrows would
	// step over it or stand still. The report itself is in the account's zone.
	const parsed = DateTime.fromObject({ year, month, day }, { zone: "utc" });
	if (!parsed.isValid || parsed.year !== year || parsed.month !== month || parsed.day !== day) {
		return null;
	}
	return parsed;
}

const parsedDay = parseRouteDay(dateString);
if (parsedDay == null) {
	await navigateTo("/dashboard");
}

const currentDay = parsedDay ?? DateTime.utc(2000, 1, 1);
const calendar = ref(new CalendarDate(currentDay.year, currentDay.month, currentDay.day));

// The donut follows the placeholder above: Tailwind's `md`, capped at its box.
// Only the chart inside <ClientOnly> may read it (see useDonutSize).
const donutBox = useTemplateRef<HTMLElement>("donutBox");
const doughnutSize = useDonutSize(donutBox);

const isoDate = parsedDay?.toISODate() ?? undefined;

function goToDay(date: DateTime) {
	const iso = date.toISODate();
	if (iso != null) navigateTo(`/day/${iso}`);
}

watch(calendar, (newCalendar) => {
	// `prevent-deselect` keeps the calendar from clearing its value; guard anyway.
	if (newCalendar == null) return;
	goToDay(DateTime.fromObject({ year: newCalendar.year, month: newCalendar.month, day: newCalendar.day }, { zone: "utc" }));
});

const formattedDate = currentDay.setLocale("en-US").toLocaleString(DateTime.DATE_HUGE);

useHead({
	title: () => (parsedDay ? `Day Summary — ${currentDay.setLocale("en-US").toLocaleString(DateTime.DATE_MED)}` : "Day Summary"),
});

const previousDay = () => goToDay(currentDay.minus({ days: 1 }));
const nextDay = () => goToDay(currentDay.plus({ days: 1 }));

const { timezone } = useAccountTimezone();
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
		date: isoDate,
	},
	immediate: parsedDay != null,
	watch: [timezone],
});
watchFetchError(dayError, "Couldn't load day");

const timeTracked = computed(() => {
	if (data.value == null) return 0;
	let timeTracked = 0;
	for (const entry of data.value.entries) {
		timeTracked += entry.owned_end_time - entry.owned_start_time;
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
		currentValue.value += entry.owned_end_time - entry.owned_start_time;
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
		percentage: totalDuration === 0 ? 0 : Math.round((goal.duration / totalDuration) * 100),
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