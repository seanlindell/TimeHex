<template>
	<!--
		Client-only by design: the minimum-duration filter below is seeded from
		localStorage in setup, and both call sites already wrap this component in
		ClientOnly of their own. Kept deliberately rather than made SSR-safe —
		this list is behind auth and below the fold, so it gains nothing from
		server rendering.
	-->
	<ClientOnly>
		<div>
			<div class="flex items-center justify-between gap-3">
				<p class="text-sm text-muted">{{ countLabel }}</p>
				<label class="flex items-center gap-2 text-sm text-muted">
					<span>Hide entries under</span>
					<UInputNumber v-model="minimumMiniutes" :min="0" size="sm" class="w-24" aria-label="Minimum minutes to show" />
					<span>min</span>
				</label>
			</div>

			<div class="mt-3 divide-y divide-muted">
				<template v-for="entry in entries" :key="entry.Id">
					<EntryBlock
						v-if="isNaN(minimumMiniutes) || entry.EndTime - entry.StartTime >= minimumMiniutes * 60"
						:entry-block="{
							id: entry.Id,
							code: entry.TimeBucketCode ?? '',
							color: entry.TimeBucketColor ?? 'var(--ui-text-dimmed)',
							description: (entry.Description && entry.Description !== '' ? entry.Description : entry.TimeBucketName) ?? '',
							duration: formatHoursMinutes(entry.EndTime - entry.StartTime),
							start: fromSeconds(entry.StartTime)
								.setLocale('en-US')
								.toLocaleString(DateTime.TIME_SIMPLE),
							end: fromSeconds(entry.EndTime)
								.setLocale('en-US')
								.toLocaleString(DateTime.TIME_SIMPLE),
							tags: entry.Tags.map((tag) => ({ id: tag.Id, code: tag.Code, color: tag.Color })),
						}"
					/>
				</template>
			</div>
		</div>
	</ClientOnly>
</template>

<script setup lang="ts">
import { DateTime } from "luxon";
import type { EntryView } from "~~/shared/types/view/EntryView";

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

const countLabel = computed(() => {
	const count = entries.value?.length ?? 0;
	return count === 1 ? "1 entry today" : `${count} entries today`;
});
</script>
