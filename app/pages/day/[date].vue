<template>
	<div class="@container">
		<div class="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 mb-5">
			<div class="flex items-center gap-3 sm:gap-4 min-w-0">
				<UFieldGroup class="shrink-0">
					<UButton color="neutral" variant="outline" size="xl" icon="i-lucide-chevron-left" class="cursor-pointer" aria-label="Previous day" @click="previousDay" />
					<UButton color="neutral" variant="outline" size="xl" icon="i-lucide-chevron-right" class="cursor-pointer" aria-label="Next day" @click="nextDay" />
				</UFieldGroup>
				<!-- On a phone the weekday takes a line of its own, above the date: one line has no room for "Wednesday, September 30, 2026". -->
				<h1 class="display text-xl sm:text-3xl xl:text-4xl text-highlighted"><span class="block sm:inline text-sm sm:text-[1em] text-muted sm:text-highlighted mb-0.5">{{ weekday }}<span class="max-sm:opacity-0">,</span>{{ " " }}</span>{{ date }}</h1>
			</div>
			<div class="flex flex-wrap gap-2">
				<UPopover>
					<UButton class="cursor-pointer" label="Calendar" size="lg" color="neutral" variant="outline" icon="i-lucide-calendar" />
					<template #content>
						<div class="w-[min(20rem,calc(100vw-1rem))] p-3 sm:p-5">
							<!-- @vue-ignore -->
							<UCalendar v-model="calendar" prevent-deselect />
						</div>
					</template>
				</UPopover>
				<UButton :to="{ path: '/entry', query: { date: isoDate } }" label="Add entry" size="lg" icon="i-lucide-plus" />
				<!-- In one column the entries come after the goals and the buckets. -->
				<UButton v-if="data?.entries.length" href="#entries" external size="lg" color="neutral" variant="ghost" trailing-icon="i-lucide-arrow-down" class="@min-[45rem]:hidden">{{ data.entries.length === 1 ? "1 entry" : `${data.entries.length} entries` }}</UButton>
			</div>
		</div>

		<!-- Not `status === 'success'`: a refresh would then swap the page for "Loading..." and back, losing the scroll position and any open dialog. A failed load clears `data`. -->
		<div v-if="data != null" class="space-y-6">
			<DayBand
				v-if="bounds"
				:entries="bandEntries"
				:day-start="bounds.DayStart"
				:day-end="bounds.NextDayStart"
				:now="clockRuns ? nowSeconds : null"
				:clock="clock"
				:hour-of="hourOf"
				:hour-cycle="hourCycle('h12')"
			/>

			<!-- By the room beside the sidebar, not the window's width: with the sidebar open, a 1024px window just holds two columns, each as wide as a phone. -->
			<div class="grid gap-6 @min-[45rem]:grid-cols-[minmax(0,1fr)_21.5rem] @min-[56rem]:grid-cols-[minmax(0,1fr)_24rem] items-start">
				<aside class="@min-[45rem]:col-start-2 @min-[45rem]:row-start-1 grid gap-6 items-start" :class="{ '@min-[42rem]:grid-cols-2 @min-[45rem]:grid-cols-1': buckets.length }">
					<section aria-labelledby="day-goals" class="panel p-4 sm:p-5">
						<div class="flex items-center gap-5">
							<HexScore :value="data.dayPercentage" :size="124" :stroke="9" />
							<div>
								<h2 id="day-goals" class="display text-xl text-highlighted">Goal Progress</h2>
								<p class="mt-1.5 text-muted">{{ goalsMet }}</p>
								<p class="text-muted tabular-nums">Time Tracked: <span class="font-bold text-highlighted whitespace-nowrap">{{ formatHoursMinutes(timeTracked) }}</span></p>
							</div>
						</div>
						<ul v-if="data.goalStatuses.length" class="mt-4 space-y-1">
							<GoalProgressRow v-for="goal in data.goalStatuses" :key="goal.goalId" :goal="goal" />
						</ul>
						<GoalShare :goals="data.goalStatuses" class="mt-3 pt-4 border-t border-default" />
						<div class="grid gap-2 mt-5">
							<UButton v-if="data.goalStatuses.length === 0" to="/goal" label="Create a goal" block color="neutral" variant="outline" icon="i-lucide-target" />
							<UButton :to="{ path: '/goaloverride', query: { date: isoDate } }" label="Create Goal Override" block color="neutral" variant="outline" icon="i-lucide-sliders-horizontal" />
						</div>
					</section>
					<section v-if="buckets.length" aria-labelledby="day-buckets" class="panel p-4 sm:p-5">
						<h2 id="day-buckets" class="display text-xl text-highlighted mb-4">Buckets</h2>
						<BucketShareList :buckets="buckets" />
					</section>
				</aside>
				<section id="entries" aria-label="Entries" class="panel p-4 sm:p-5 @min-[45rem]:col-start-1 @min-[45rem]:row-start-1 min-w-0">
					<ClientOnly>
						<EntryList :date="isoDate" :entries="dayEntries">
							<template #title><h2 class="display text-xl text-highlighted">Entries</h2></template>
						</EntryList>
						<template #fallback><div class="h-96" /></template>
					</ClientOnly>
				</section>
			</div>
		</div>

		<div v-else>
			<div v-if="status === 'pending'" class="text-muted">Loading...</div>
			<div v-else class="text-error">This day could not be loaded. Reload the page to try again.</div>
		</div>
	</div>
</template>

<script lang="ts" setup>
import { CalendarDate } from "@internationalized/date";
import { DateTime } from "luxon";
import type { dataGoalStatusType } from "~~/shared/types/dataGoalStatus.interface";
import type { dataTimeEntryType } from "~~/shared/types/dataTimeEntry.interface";
import type { DayBoundsView } from "~~/shared/types/view/DayBoundsView";
import type { EntryView } from "~~/shared/types/view/EntryView";
import { formatClock } from "~~/shared/utils/clockFormat";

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

const weekday = currentDay.setLocale("en-US").toFormat("cccc");
const date = currentDay.setLocale("en-US").toLocaleString(DateTime.DATE_FULL);

useHead({
	title: () => (parsedDay ? `Day Summary — ${currentDay.setLocale("en-US").toLocaleString(DateTime.DATE_MED)}` : "Day Summary"),
});

const previousDay = () => goToDay(currentDay.minus({ days: 1 }));
const nextDay = () => goToDay(currentDay.plus({ days: 1 }));

const { timezone, todayDateString, fromSeconds } = useAccountTimezone();
const { data: availableTags, refresh: refreshTags } = useTagCatalog();
const { hourCycle } = useClockFormat();
const { watchFetchError } = useApi();
const dayRequest = { params: { date: isoDate }, immediate: parsedDay != null, watch: [timezone] };
const [
	{ data, status, error: dayError },
	// From the account's timezone history, so the strip and the entry list below it agree on a day from before a move.
	{ data: bounds, error: boundsError },
] = await Promise.all([
	useFetch<{
		entries: dataTimeEntryType[];
		goalStatuses: dataGoalStatusType[];
		dayPercentage: number;
	}>("/api/composite/day", dayRequest),
	useFetch<DayBoundsView>("/api/user/day-bounds", dayRequest),
]);
watchFetchError(dayError, "Couldn't load day");
watchFetchError(boundsError, "Couldn't load the day's timeline");

const timeTracked = computed(() => (data.value?.entries ?? []).reduce((sum, entry) => sum + entry.owned_end_time - entry.owned_start_time, 0));

const goalsMet = computed(() => {
	const goals = data.value?.goalStatuses ?? [];
	if (goals.length === 0) return "No goals on this day.";
	return `${goals.filter((goal) => goal.status === "complete").length} of ${goals.length} goals met`;
});

const bandEntries = computed(() => (data.value?.entries ?? [])
	.map((entry) => ({
		id: entry.id,
		start: entry.owned_start_time,
		end: entry.owned_end_time,
		code: entry.time_bucket_code ?? "",
		name: entry.time_bucket_name ?? "",
		note: entry.description ?? "",
		color: entry.time_bucket_color ?? "#94a3b8",
	}))
	.sort((a, b) => a.start - b.start));

const buckets = computed(() => {
	const totals = new Map<string, { id: string; code: string; name: string; color: string; seconds: number }>();
	for (const entry of data.value?.entries ?? []) {
		// By id: a bucket made after another was deleted can have the same code.
		const id = String(entry.time_bucket_id ?? entry.time_bucket_code);
		const bucket = totals.get(id) ?? { id, code: entry.time_bucket_code ?? "", name: entry.time_bucket_name ?? "", color: entry.time_bucket_color ?? "#94a3b8", seconds: 0 };
		bucket.seconds += entry.owned_end_time - entry.owned_start_time;
		totals.set(id, bucket);
	}
	return [...totals.values()].sort((a, b) => b.seconds - a.seconds);
});

// Only in the browser: the server has no clock to tick, and its "now" is never the browser's.
const mounted = useMounted();
const clockRuns = computed(() => mounted.value && isoDate === todayDateString.value);
const nowSeconds = useNowSeconds(clockRuns);

/**
 * Historical IANA zone name on the clock the account kept at `seconds`.
 */
function historicalZoneAt(seconds: number, end = false): string | undefined {
	const at = end ? seconds - 1 : seconds;
	const zones = bounds.value?.Zones ?? [];
	return (zones.filter((candidate) => candidate.Since <= at).at(-1) ?? zones[0])?.Name;
}

// Refresh the shared tag list once if a day entry carries a tag created on
// another device after the header loaded the catalog.
const tagsAskedFor = new Set<number>();
watch([data, availableTags], ([day, tagList]) => {
	if (import.meta.server || day == null || tagList == null) return;
	const known = new Set(tagList.map((tag) => tag.Id));
	const unknown = day.entries
		.flatMap((entry) => entry.tag_ids ?? [])
		.filter((tagId) => !known.has(tagId) && !tagsAskedFor.has(tagId));
	if (unknown.length > 0) {
		for (const tagId of unknown) tagsAskedFor.add(tagId);
		void refreshTags();
	}
}, { immediate: true });

const dayEntries = computed<EntryView[]>(() => {
	const tagsById = new Map((availableTags.value ?? []).map((tag) => [
		tag.Id,
		{ Id: tag.Id, Name: tag.Name, Code: tag.Code, Color: tag.Color },
	]));
	return (data.value?.entries ?? []).map((entry) => ({
		Id: entry.id,
		StartTime: entry.start_time,
		EndTime: entry.end_time,
		OwnedStartTime: entry.owned_start_time,
		OwnedEndTime: entry.owned_end_time,
		OwnedStartZone: historicalZoneAt(entry.owned_start_time),
		OwnedEndZone: historicalZoneAt(entry.owned_end_time, true),
		Description: entry.description,
		TimeBucketId: entry.time_bucket_id,
		TimeBucketName: entry.time_bucket_name,
		TimeBucketCode: entry.time_bucket_code,
		TimeBucketColor: entry.time_bucket_color,
		Tags: (entry.tag_ids ?? [])
			.map((tagId) => tagsById.get(tagId))
			.filter((tag): tag is NonNullable<typeof tag> => tag != null),
	}));
});

/**
 * An instant on the clock the account kept at the time, like the entry list
 * (`OwnedStartZone`): changing the zone in settings leaves older days as they were.
 */
function onDayClock(seconds: number, end = false) {
	const zoneName = historicalZoneAt(seconds, end);
	const current = fromSeconds(seconds);
	const historical = zoneName ? current.setZone(zoneName) : current;
	return historical.isValid ? historical : current;
}
const clock = (seconds: number, end?: boolean) => formatClock(onDayClock(seconds, end), hourCycle("h12"));
const hourOf = (seconds: number) => {
	const time = onDayClock(seconds);
	return time.hour + time.minute / 60;
};
</script>
