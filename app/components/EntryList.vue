<template>
	<!--
		Client-only by design: the minimum-duration filter below is seeded from
		localStorage in setup, and both call sites (day/[date].vue, the dashboard
		widget grid) already wrap this component in ClientOnly of their own. Kept
		deliberately rather than made SSR-safe — this list is behind auth and
		below the fold, so it gains nothing from server rendering.
	-->
	<ClientOnly>
		<div class="flex flex-col gap-2">
			<div class="flex flex-wrap items-center justify-between gap-2">
				<span class="readout text-xs text-muted">{{ shown.length }} of {{ entries?.length ?? 0 }} entries</span>
				<UFormField label="Hide shorter than (minutes)" size="xs" class="flex items-center gap-2" :ui="{ label: 'text-xs text-muted', container: 'mt-0' }">
					<UInputNumber v-model="minimumMiniutes" size="xs" :min="0" class="w-24" />
				</UFormField>
			</div>

			<div class="overflow-x-auto -mx-1 px-1">
				<div class="sm:min-w-[640px]">
					<!-- The column heads, aligned with the rows below. -->
					<div class="log-grid px-2 py-1 text-xs text-muted border-b border-default" aria-hidden="true">
						<span>Start</span>
						<span class="hidden sm:block">End</span>
						<span>Code</span>
						<span>Description</span>
						<span class="hidden sm:block">Tags</span>
						<span class="text-right">Duration</span>
					</div>

					<ul v-if="shown.length > 0" class="flex flex-col divide-y divide-muted">
						<li v-for="entry in shown" :key="entry.Id">
							<NuxtLink
								:to="`/entry/${entry.Id}`"
								class="log-grid items-center px-2 py-1.5 border-l-2 hover:bg-elevated focus-ring rounded-sm transition-colors motion-reduce:transition-none"
								:style="{ borderLeftColor: entry.TimeBucketColor ?? 'var(--ui-border-accented)' }"
								:aria-label="`Edit entry: ${entryTitle(entry)}, ${timeLabel(entry.StartTime)} to ${timeLabel(entry.EndTime)}, ${formatDuration(entry.EndTime - entry.StartTime)}`"
							>
								<span class="readout text-sm text-default">{{ timeLabel(entry.StartTime) }}</span>
								<span class="readout text-sm text-muted hidden sm:block">{{ timeLabel(entry.EndTime) }}</span>
								<span class="readout text-sm font-semibold" :style="{ color: entry.TimeBucketColor ?? undefined }">{{ entry.TimeBucketCode ?? "—" }}</span>
								<span class="text-sm text-highlighted truncate">{{ entryTitle(entry) }}</span>
								<span class="hidden sm:flex flex-wrap gap-1 min-w-0">
									<CockpitTagChip v-for="tag in entry.Tags" :key="tag.Id" :code="tag.Code" :color="tag.Color" />
								</span>
								<span class="readout text-sm text-highlighted text-right">{{ formatDuration(entry.EndTime - entry.StartTime) }}</span>
							</NuxtLink>
						</li>
					</ul>
					<p v-else class="px-2 py-6 text-sm text-muted text-center">No entries to show.</p>
				</div>
			</div>
		</div>
	</ClientOnly>
</template>

<script setup lang="ts">
import { DateTime } from "luxon";
import formatDuration from "~/utils/formatDuration";
import type { EntryView } from "~~/shared/types/view/EntryView";

/**
 * The day's entries as a dense log: start, end, code, description, tags and
 * duration, each row a link to the entry with its left edge painted in the
 * bucket colour.
 */
const { date = undefined } = defineProps<{ date?: string }>();

// Entry times are rendered in the account's timezone, matching the day the
// server grouped them into — see useAccountTimezone.
const { fromSeconds } = useAccountTimezone();

const apiUrl = date !== undefined ? `/api/entry/summary?date=${date}` : "/api/entry/today";
const { watchFetchError } = useApi();
const { data: entries, error: entriesError } = useFetch<EntryView[]>(apiUrl);
watchFetchError(entriesError, "Couldn't load entries");

const minimumMiniutes = ref(localStorage.getItem("minimumMiniutes") != null ? Number(localStorage.getItem("minimumMiniutes")) : 5);

watch(minimumMiniutes, (newValue: number) => {
	localStorage.setItem("minimumMiniutes", newValue.toString());
});

const shown = computed(() =>
	(entries.value ?? []).filter((entry) => isNaN(minimumMiniutes.value) || entry.EndTime - entry.StartTime >= minimumMiniutes.value * 60),
);

function timeLabel(seconds: number): string {
	return fromSeconds(seconds).setLocale("en-US").toLocaleString(DateTime.TIME_24_SIMPLE);
}

function entryTitle(entry: EntryView): string {
	return (entry.Description && entry.Description !== "" ? entry.Description : entry.TimeBucketName) ?? "";
}
</script>

<style scoped>
/* A phone keeps start, code, description and duration; the end time and the tags are one tap away on the entry. */
.log-grid {
	display: grid;
	grid-template-columns: 3rem 2.75rem minmax(0, 1fr) 4.5rem;
	column-gap: 0.5rem;
}
@media (min-width: 640px) {
	.log-grid {
		grid-template-columns: 4rem 4rem 4.5rem minmax(10rem, 1fr) minmax(6rem, 14rem) 5.5rem;
		column-gap: 0.75rem;
	}
}
</style>
