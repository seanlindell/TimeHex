<template>
	<!--
		Client-only by design: the minimum-duration filter below is seeded from
		localStorage in setup, and both call sites (day/[date].vue, the dashboard
		widget grid) already wrap this component in ClientOnly of their own. Kept
		deliberately rather than made SSR-safe — this list is behind auth and
		below the fold, so it gains nothing from server rendering.
	-->
	<ClientOnly>
		<div>
			<div class="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 mb-3">
				<div class="flex items-baseline gap-3">
					<slot name="title" />
					<p v-if="entries?.length" class="text-sm text-muted">{{ countLabel }}</p>
				</div>
				<UFormField label="Hide entries under" orientation="horizontal" :ui="{ root: 'items-center gap-2', label: 'text-sm font-medium text-muted' }">
					<UInputNumber v-model="minimumMinutes" :min="0" size="sm" class="w-28" style="font-size: 16px;" placeholder="Minutes" aria-label="Hide entries under this many minutes" />
				</UFormField>
			</div>

			<div v-if="entries?.length === 0" class="rounded-2xl border-2 border-dashed border-accented px-5 py-10 text-center">
				<p class="font-semibold text-highlighted">Nothing tracked yet</p>
				<p class="mt-1 text-sm text-muted">Start the timer above, or add an entry for time that has already passed.</p>
			</div>
			<div v-for="entry in entries" :key="entry.Id" class="border-t border-default first-of-type:border-t-0 py-1">
				<EntryBlock
					v-if="entry.OwnedEndTime - entry.OwnedStartTime >= minimumSeconds"
					:entry-block="{
						id: entry.Id,
						code: entry.TimeBucketCode ?? '',
						color: entry.TimeBucketColor ?? '#000000',
						description: (entry.Description && entry.Description !== '' ? entry.Description : entry.TimeBucketName) ?? '',
						duration: formatHoursMinutes(entry.OwnedEndTime - entry.OwnedStartTime),
						start: displayTime(entry.OwnedStartTime, entry.OwnedStartZone)
							.setLocale('en-US')
							.toLocaleString(DateTime.TIME_SIMPLE),
						end: displayTime(entry.OwnedEndTime, entry.OwnedEndZone)
							.setLocale('en-US')
							.toLocaleString(DateTime.TIME_SIMPLE),
						tags: entry.Tags.map((tag) => ({ id: tag.Id, code: tag.Code, color: tag.Color })),
					}"
					@split="openSplit(entry)"
				/>
			</div>

			<EntrySplitModal v-if="splitting" v-model:open="splitOpen" :entry="splitting" />
		</div>
	</ClientOnly>
</template>

<script setup lang="ts">
import { DateTime } from "luxon";
import type { EntryView } from "~~/shared/types/view/EntryView";

const { date = undefined } = defineProps<{ date?: string }>();

// Entry times are rendered in the account's timezone, matching the day the
// server grouped them into — see useAccountTimezone. They are the Owned*
// times: the part of each entry this day counts under the account's Entry
// Day Ownership setting (the stored times differ only under split_time).
const { fromSeconds, timezone } = useAccountTimezone();

function displayTime(seconds: number, zone?: string) {
	const current = fromSeconds(seconds);
	const historical = zone ? current.setZone(zone) : current;
	return historical.isValid ? historical : current;
}

const apiUrl = date !== undefined ? `/api/entry/summary?date=${date}` : "/api/entry/today";
const { watchFetchError } = useApi();
const { data: entries, error: entriesError } = useFetch<EntryView[]>(apiUrl, { watch: [timezone] });
watchFetchError(entriesError, "Couldn't load entries");

// The entry as it was listed when Split was pressed. A refresh of the list
// under the open dialog leaves it alone.
const splitting = shallowRef<EntryView | null>(null);
const splitOpen = ref(false);

function openSplit(entry: EntryView) {
	splitting.value = entry;
	splitOpen.value = true;
}

const storedMinimum = localStorage.getItem("minimumMiniutes");
const minimumMinutes = ref(storedMinimum === null ? 5 : storedMinimum === "" ? undefined : Number(storedMinimum));
const minimumSeconds = computed(() => (minimumMinutes.value || 0) * 60);

const hiddenCount = computed(() => (entries.value ?? []).filter((entry) => entry.OwnedEndTime - entry.OwnedStartTime < minimumSeconds.value).length);
const countLabel = computed(() => {
	const total = entries.value?.length ?? 0;
	return hiddenCount.value > 0 ? `${total - hiddenCount.value} of ${total} shown` : `${total}`;
});

watch(minimumMinutes, (value) => {
	localStorage.setItem("minimumMiniutes", value?.toString() ?? "");
});

</script>
