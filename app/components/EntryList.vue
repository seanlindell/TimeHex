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
				<div v-if="entries?.length !== 0" class="flex items-center gap-2 text-sm text-muted">
					<label :for="minimumId">Hide entries under</label>
					<UInputNumber :id="minimumId" v-model="minimumMinutes" :min="0" size="sm" class="w-24" style="font-size: 16px;" :aria-describedby="`${minimumId}-unit`" />
					<span :id="`${minimumId}-unit`">min</span>
				</div>
			</div>

			<!-- An entry needs a bucket, so a new account is sent to make one first. -->
			<EmptyState v-if="entries?.length === 0 && buckets?.length === 0" icon="i-lucide-archive" title="Start with a bucket" body="A bucket is a kind of time, like work or sleep. Create one, then start the timer or add an entry.">
				<UButton to="/bucket" icon="i-lucide-plus" size="lg">Create bucket</UButton>
				<UButton v-if="!date" to="/entry" size="lg" color="neutral" variant="outline">Add entry</UButton>
			</EmptyState>
			<div v-else-if="entries?.length === 0" class="rounded-2xl border-2 border-dashed border-accented px-5 py-10 text-center">
				<p class="font-bold text-highlighted">{{ date ? "No entries on this day" : "No entries yet today" }}</p>
				<p class="mt-1 text-sm text-muted">{{ date ? "Use Add entry to log time for this day." : "The timer saves one when you stop it. For time that has already passed, add an entry." }}</p>
				<UButton v-if="!date" to="/entry" icon="i-lucide-plus" class="mt-4">Add entry</UButton>
			</div>
			<div v-else-if="entries && shown.length === 0" class="border-t border-default py-8 text-center">
				<p class="text-muted">Every entry is shorter than {{ minimumMinutes }} {{ minimumMinutes === 1 ? "minute" : "minutes" }}.</p>
				<UButton color="neutral" variant="outline" class="mt-3 cursor-pointer" @click="minimumMinutes = 0">Show all entries</UButton>
			</div>
			<div v-for="entry in shown" :key="entry.Id" class="border-t border-default py-1">
				<EntryBlock
					:entry-block="{
						id: entry.Id,
						code: entry.TimeBucketCode ?? '',
						color: entry.TimeBucketColor ?? '#000000',
						description: (entry.Description && entry.Description !== '' ? entry.Description : entry.TimeBucketName) ?? '',
						duration: formatHoursMinutes(entry.OwnedEndTime - entry.OwnedStartTime),
						start: formatClock(displayTime(entry.OwnedStartTime, entry.OwnedStartZone), hourCycle('h12')),
						end: formatClock(displayTime(entry.OwnedEndTime, entry.OwnedEndZone), hourCycle('h12')),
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
import { formatClock } from "~~/shared/utils/clockFormat";
import type { EntryView } from "~~/shared/types/view/EntryView";

const props = defineProps<{ date?: string; entries?: EntryView[] }>();

// Entry times are rendered in the account's timezone, matching the day the
// server grouped them into — see useAccountTimezone. They are the Owned*
// times: the part of each entry this day counts under the account's Entry
// Day Ownership setting (the stored times differ only under split_time).
const { fromSeconds, timezone } = useAccountTimezone();
const { hourCycle } = useClockFormat();

function displayTime(seconds: number, zone?: string) {
	const current = fromSeconds(seconds);
	const historical = zone ? current.setZone(zone) : current;
	return historical.isValid ? historical : current;
}

const hasProvidedEntries = props.entries !== undefined;
const apiUrl = props.date !== undefined ? `/api/entry/summary?date=${props.date}` : "/api/entry/today";
const { watchFetchError } = useApi();
const { data: fetchedEntries, error: entriesError } = useFetch<EntryView[]>(apiUrl, {
	immediate: !hasProvidedEntries,
	watch: hasProvidedEntries ? false : [timezone],
});
if (!hasProvidedEntries) {
	watchFetchError(entriesError, "Couldn't load entries");
}
const entries = computed(() => (props.entries !== undefined ? props.entries : fetchedEntries.value));
// Shared with the header's bucket list.
const { data: buckets } = useActiveBuckets();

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

const minimumId = useId();

const shown = computed(() => (entries.value ?? []).filter((entry) => entry.OwnedEndTime - entry.OwnedStartTime >= minimumSeconds.value));
const countLabel = computed(() => {
	const hidden = (entries.value?.length ?? 0) - shown.value.length;
	return `${shown.value.length} ${shown.value.length === 1 ? "entry" : "entries"}${hidden > 0 ? `, ${hidden} hidden` : ""}`;
});

watch(minimumMinutes, (value) => {
	localStorage.setItem("minimumMiniutes", value?.toString() ?? "");
});

</script>
