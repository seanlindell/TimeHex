<template>
	<div>
		<div class="flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
			<div class="min-w-0">
				<p class="text-sm text-muted">{{ relativeLabel }}</p>
				<h1 class="display text-2xl md:text-3xl font-semibold text-highlighted">{{ formattedDate }}</h1>
			</div>

			<div class="flex flex-wrap items-center gap-2">
				<div class="flex items-center gap-1">
					<UButton color="neutral" variant="outline" icon="i-lucide-chevron-left" square class="cursor-pointer" aria-label="Previous day" @click="previousDay" />
					<UPopover>
						<UButton class="cursor-pointer" color="neutral" variant="outline" icon="i-lucide-calendar" aria-label="Pick a day" />
						<template #content>
							<div class="p-3">
								<!-- @vue-ignore -->
								<UCalendar v-model="calendar" />
							</div>
						</template>
					</UPopover>
					<UButton color="neutral" variant="outline" icon="i-lucide-chevron-right" square class="cursor-pointer" aria-label="Next day" @click="nextDay" />
				</div>
				<UButton v-if="!isToday" to="/today" color="neutral" variant="outline" class="cursor-pointer">Today</UButton>
				<UButton v-else color="neutral" variant="outline" icon="i-lucide-crosshair" class="cursor-pointer" @click="timeline?.scrollToNow()">Now</UButton>
				<UButton to="/entry" icon="i-lucide-plus" class="cursor-pointer">Add entry</UButton>
			</div>
		</div>

		<div v-if="status === 'success' && data != null" class="mt-6 grid gap-5 lg:grid-cols-[minmax(0,1fr)_21rem] lg:grid-rows-[auto_1fr]">
			<!-- Goals: the day's percentage as one number, then each goal as a rail. -->
			<section aria-labelledby="goals-heading" class="surface p-4 md:p-5 lg:col-start-2 lg:row-start-1 self-start">
				<div class="flex items-end gap-4">
					<p class="display text-3xl lg:text-4xl font-semibold leading-none text-highlighted">{{ Math.floor(data.dayPercentage) }}<span class="text-xl lg:text-2xl text-muted">%</span></p>
					<div class="min-w-0 flex-1 pb-1">
						<p class="text-sm text-muted">{{ isToday ? "of today's goals" : "of the day's goals" }}</p>
						<div class="mt-1.5 h-1 overflow-hidden rounded-full bg-accented" aria-hidden="true">
							<div class="h-full rounded-full bg-primary" :style="{ width: `${Math.max(0, Math.min(100, data.dayPercentage))}%` }" />
						</div>
					</div>
				</div>

				<h2 id="goals-heading" class="sr-only">Goals</h2>
				<div v-if="data.goalStatuses.length" class="mt-3 divide-y divide-muted border-t border-muted">
					<GoalStatusBlock v-for="goal in data.goalStatuses" :key="goal.goalId" :goal="goal" />
				</div>
				<p v-else class="mt-3 text-sm text-muted">No goals apply to this day.</p>
				<ULink :to="{ path: '/goaloverride', query: { date: isoDate } }" class="mt-1 inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline">
					<UIcon name="i-lucide-sliders-horizontal" class="size-4" aria-hidden="true" />
					Create goal override
				</ULink>
			</section>

			<!-- The timeline. -->
			<section aria-labelledby="timeline-heading" class="surface min-w-0 self-start overflow-hidden lg:col-start-1 lg:row-start-1 lg:row-span-2">
				<div class="flex items-center justify-between gap-3 border-b border-default px-4 py-3">
					<h2 id="timeline-heading" class="text-sm font-medium text-muted">
						Timeline
						<span class="text-dimmed" aria-hidden="true">·</span>
						{{ entryCountLabel }}
					</h2>
					<span class="text-sm tabular-nums text-muted">{{ formatHoursMinutes(trackedSeconds) }} tracked</span>
				</div>
				<ClientOnly>
					<DayTimeline
						ref="timeline"
						:class="timelineHeightClass"
						:entries="entries ?? []"
						:day-start="dayStart"
						:day-end="dayEnd"
						:now-seconds="isToday ? nowSeconds : null"
						:flow="isToday ? (flow ?? null) : null"
						:tags="tags ?? []"
					/>
					<template #fallback>
						<div :class="timelineHeightClass" />
					</template>
				</ClientOnly>
			</section>

			<!-- What the day was made of. -->
			<section aria-labelledby="composition-heading" class="surface p-4 md:p-5 lg:col-start-2 lg:row-start-2 self-start">
				<h2 id="composition-heading" class="text-sm font-medium text-muted">Day composition</h2>
				<ClientOnly>
					<DayComposition class="mt-2" :segments="segments" />
				</ClientOnly>
			</section>
		</div>

		<div v-else class="mt-6 surface p-6 text-sm text-muted">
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
import type { EntryView } from "~~/shared/types/view/EntryView";
import type { CompositionSegment } from "~/components/day/DayComposition.vue";
import DayTimeline from "~/components/day/DayTimeline.vue";

const route = useRoute();
const dateString = route.params.date as string;

const [year, month, day] = dateString.split("-").map(Number);
if (year == undefined || month == undefined || day == undefined || !DateTime.fromObject({ year, month, day }).isValid) {
	await navigateTo("/today", { replace: true });
}

const calendar = ref(new CalendarDate(year!, month!, day!));

// The route date may be unpadded (e.g. 2026-7-2); the override form needs ISO.
const isoDate = DateTime.fromObject({ year, month, day }).toISODate() ?? undefined;

watch(calendar, (newCalendar) => {
	navigateTo(`/day/${newCalendar.toString()}`);
});

// A "day" is the account's day — see useAccountTimezone. Computed, so the
// bounds move with the zone if it lands after the first paint.
const { fromObject, now, todayDateString } = useAccountTimezone();
const dayStartDateTime = computed(() => fromObject({ year, month, day }).startOf("day"));
const dayStart = computed(() => dayStartDateTime.value.toSeconds());
const dayEnd = computed(() => dayStartDateTime.value.plus({ days: 1 }).startOf("day").toSeconds());

const isToday = computed(() => todayDateString.value === isoDate);

const formattedDate = DateTime.fromObject({ year, month, day }).toLocaleString(DateTime.DATE_HUGE);

const relativeLabel = computed(() => {
	const label = dayStartDateTime.value.toRelativeCalendar({ base: now() }) ?? "";
	return label.charAt(0).toUpperCase() + label.slice(1);
});

function navigateToDay(offset: number) {
	const target = DateTime.fromObject({ year, month, day }).plus({ days: offset });
	navigateTo(`/day/${target.toISODate()}`);
}
const previousDay = () => navigateToDay(-1);
const nextDay = () => navigateToDay(1);

const { watchFetchError } = useApi();
const {
	data,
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

// The timeline wants the entries with their tags, which this endpoint carries.
const { data: entries, error: entriesError } = await useFetch<EntryView[]>(`/api/entry/summary?date=${dateString}`);
watchFetchError(entriesError, "Couldn't load entries");

const { flow, tags } = useCurrentFlow();

// Ticks only while the page shows today, so a past day runs no timer — and
// only in the browser, since an interval has no business on the server.
const nowSeconds = useNowSeconds(computed(() => import.meta.client && isToday.value));

const timeline = ref<InstanceType<typeof DayTimeline> | null>(null);

// The timeline scrolls inside its own panel. On a phone it takes a little over
// half the screen; from lg up it fills what the top bar, the heading and the
// dock leave, so the page itself need not scroll.
const timelineHeightClass = "h-[56dvh] lg:h-[calc(100dvh-var(--dock-height)-15.75rem)] lg:min-h-96";

/** Seconds of every entry that lands in the day, plus the running timer on today. */
const segments = computed<CompositionSegment[]>(() => {
	const byBucket = new Map<string, CompositionSegment>();

	const add = (code: string, name: string, color: string, seconds: number) => {
		if (seconds <= 0) return;
		const key = code || name;
		const existing = byBucket.get(key);
		if (existing) existing.seconds += seconds;
		else byBucket.set(key, { key, code, name, color, seconds });
	};

	for (const entry of entries.value ?? []) {
		const start = Math.max(entry.StartTime, dayStart.value);
		const end = Math.min(entry.EndTime, dayEnd.value);
		add(entry.TimeBucketCode ?? "", entry.TimeBucketName ?? "No bucket", entry.TimeBucketColor ?? "var(--ui-text-dimmed)", end - start);
	}

	if (isToday.value && flow.value?.Id != null && flow.value.StartTime != null) {
		const start = Math.max(flow.value.StartTime, dayStart.value);
		const end = Math.min(nowSeconds.value, dayEnd.value);
		add(flow.value.Code ?? "", flow.value.TimeBucketName ?? "No bucket", flow.value.TimeBucketColor ?? "var(--ui-text-dimmed)", end - start);
	}

	return [...byBucket.values()].sort((a, b) => b.seconds - a.seconds);
});

const trackedSeconds = computed(() => segments.value.reduce((sum, segment) => sum + segment.seconds, 0));

const entryCountLabel = computed(() => {
	const count = entries.value?.length ?? 0;
	return count === 1 ? "1 entry" : `${count} entries`;
});
</script>
