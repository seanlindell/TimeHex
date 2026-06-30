<template>
	<ClientOnly>
		<div>
			<div class="flex justify-center">
				<UInputNumber v-model="minimumMiniutes" style="font-size: 16px;" class="mt-2" placeholder="Minimum Minutes" />
			</div>
			<div class="text-sm text-center">Minimum Duration to Show</div>

			<div v-for="entry in entries" :key="entry.Id">
				<EntryBlock
					v-if="isNaN(minimumMiniutes) || entry.EndTime - entry.StartTime >= minimumMiniutes * 60"
					:entry-block="{
						id: entry.Id,
						code: entry.TimeBucketCode ?? '',
						color: entry.TimeBucketColor ?? '#000000',
						description: (entry.Description && entry.Description !== '' ? entry.Description : entry.TimeBucketName) ?? '',
						duration: formatDuration(entry.EndTime - entry.StartTime) ?? '',
						start: DateTime.fromSeconds(entry.StartTime)
							.setLocale('en-US')
							.toLocaleString(DateTime.TIME_SIMPLE),
						end: DateTime.fromSeconds(entry.EndTime)
							.setLocale('en-US')
							.toLocaleString(DateTime.TIME_SIMPLE),
						tags: entry.Tags.map((tag) => ({ id: tag.Id, code: tag.Code, color: tag.Color })),
					}"
				/>
			</div>
		</div>
	</ClientOnly>
</template>

<script setup lang="ts">
// TODO: Adjust .toLocaleString() use because it is causing hydration errors
import { DateTime } from "luxon";
import formatDuration from "~/utils/formatDuration";
import type { EntryView } from "~~/shared/types/view/EntryView";

const { date = undefined } = defineProps<{ date?: string }>();

const apiUrl = date !== undefined ? `/api/entry/summary?date=${date}` : "/api/entry/today";
const { watchFetchError } = useApi();
const { data: entries, error: entriesError } = useFetch<EntryView[]>(apiUrl);
watchFetchError(entriesError, "Couldn't load entries");

const minimumMiniutes = ref(localStorage.getItem("minimumMiniutes") != null ? Number(localStorage.getItem("minimumMiniutes")) : 5);

watch(minimumMiniutes, (newValue: number) => {
	localStorage.setItem("minimumMiniutes", newValue.toString());
});

</script>
