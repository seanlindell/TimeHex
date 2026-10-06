<template>
	<!--
		Client-only by design: the minimum-duration filter below is seeded from
		localStorage in setup, and both call sites (day/[date].vue, the widget
		board) already wrap this component in ClientOnly of their own. Kept
		deliberately rather than made SSR-safe — this list is behind auth and
		below the fold, so it gains nothing from server rendering.
	-->
	<ClientOnly>
		<div>
			<div class="flex items-center gap-3 mb-3" :class="heading ? 'justify-between' : 'justify-end'">
				<h2 v-if="heading" class="text-lg font-semibold text-highlighted">{{ heading }}</h2>
				<label class="flex items-center gap-2 text-sm text-muted">
					<span class="whitespace-nowrap">Hide under</span>
					<UInputNumber v-model="minimumMiniutes" size="sm" :min="0" class="w-24" aria-label="Minimum minutes to show" />
					<span>min</span>
				</label>
			</div>

			<div v-if="visibleEntries.length > 0" class="flex flex-col gap-2">
				<EntryPill
					v-for="entry in visibleEntries"
					:key="entry.Id"
					:entry="{
						id: entry.Id,
						code: entry.TimeBucketCode ?? '',
						color: entry.TimeBucketColor ?? '#5f7a70',
						description: (entry.Description && entry.Description !== '' ? entry.Description : entry.TimeBucketName) ?? '',
						duration: formatDuration(entry.EndTime - entry.StartTime) ?? '',
						when: `${clock(entry.StartTime)} – ${clock(entry.EndTime)}`,
						tags: entry.Tags.map((tag) => ({ id: tag.Id, code: tag.Code, color: tag.Color })),
					}"
				/>
			</div>
			<p v-else class="rounded-tile border border-dashed border-accented p-6 text-center text-sm text-muted">
				{{ (entries?.length ?? 0) > 0 ? "Every entry is shorter than the minimum." : "Nothing tracked yet." }}
			</p>
		</div>
	</ClientOnly>
</template>

<script setup lang="ts">
import { DateTime } from "luxon";
import formatDuration from "~/utils/formatDuration";
import type { EntryView } from "~~/shared/types/view/EntryView";

const { date = undefined, heading = "Entries" } = defineProps<{
	date?: string;
	/** The list's own heading; pass an empty string where a parent already titles it. */
	heading?: string;
}>();

// Entry times are rendered in the account's timezone, matching the day the
// server grouped them into — see useAccountTimezone.
const { fromSeconds } = useAccountTimezone();

function clock(seconds: number) {
	return fromSeconds(seconds).setLocale("en-US").toLocaleString(DateTime.TIME_SIMPLE);
}

const apiUrl = date !== undefined ? `/api/entry/summary?date=${date}` : "/api/entry/today";
const { watchFetchError } = useApi();
const { data: entries, error: entriesError } = useFetch<EntryView[]>(apiUrl);
watchFetchError(entriesError, "Couldn't load entries");

const minimumMiniutes = ref(localStorage.getItem("minimumMiniutes") != null ? Number(localStorage.getItem("minimumMiniutes")) : 5);

watch(minimumMiniutes, (newValue: number) => {
	localStorage.setItem("minimumMiniutes", newValue.toString());
});

const visibleEntries = computed(() => (entries.value ?? []).filter((entry) => isNaN(minimumMiniutes.value) || entry.EndTime - entry.StartTime >= minimumMiniutes.value * 60));
</script>
