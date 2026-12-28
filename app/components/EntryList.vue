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
			<div class="flex justify-center">
				<UFormField label="Minimum Duration to Show" class="mt-2">
					<UInputNumber v-model="minimumMinutes" style="font-size: 16px;" placeholder="Minimum Minutes" />
				</UFormField>
			</div>

			<div v-for="entry in entries" :key="entry.Id">
				<EntryBlock
					v-if="entry.OwnedEndTime - entry.OwnedStartTime >= minimumSeconds"
					:entry-block="{
						id: entry.Id,
						code: entry.TimeBucketCode ?? '',
						color: entry.TimeBucketColor ?? '#000000',
						description: (entry.Description && entry.Description !== '' ? entry.Description : entry.TimeBucketName) ?? '',
						duration: formatDuration(entry.OwnedEndTime - entry.OwnedStartTime) ?? '',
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
import formatDuration from "~/utils/formatDuration";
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

watch(minimumMinutes, (value) => {
	localStorage.setItem("minimumMiniutes", value?.toString() ?? "");
});

</script>
