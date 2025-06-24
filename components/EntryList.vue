<template>
	<ClientOnly>
		<div>
			<h2 class="text-2xl font-h2ld text-center">Time Activity Today</h2>
			<div class="flex justify-center">
				<UInputNumber style="font-size: 16px;" v-model="minimumMiniutes" class="mt-2" placeholder="Minimum Minutes" />
			</div>
			<div class="text-sm text-center">Minimum Duration to Show</div>

			<div class="grid gap-4 p-2" v-if="status == 'pending'">
				<USkeleton class="h-16" />
				<USkeleton class="h-16" />
				<USkeleton class="h-16" />
				<USkeleton class="h-16" />
				<USkeleton class="h-16" />
				<USkeleton class="h-16" />
			</div>

			<div v-for="entry in entries" :key="entry.id">
				<EntryBlock
					v-if="isNaN(minimumMiniutes) || entry.end_time - entry.start_time >= minimumMiniutes * 60"
					:entryBlock="{
						id: entry.id,
						code: entry.time_bucket_code ?? '',
						color: entry.time_bucket_color ?? '#000000',
						description: (entry.description !== '' ? entry.description : entry.time_bucket_name) ?? '',
						duration: formatDuration(entry.end_time - entry.start_time),
						start: DateTime.fromSeconds(entry.start_time)
							.setLocale('en-US')
							.toLocaleString(DateTime.TIME_SIMPLE),
						end: DateTime.fromSeconds(entry.end_time)
							.setLocale('en-US')
							.toLocaleString(DateTime.TIME_SIMPLE),
					}"
				/>
			</div>
		</div>
	</ClientOnly>
</template>

<script setup lang="ts">
// TODO: Adjust .toLocaleString() use because it is causing hydration errors
const { date } = defineProps<{ date: string }>();

const apiUrl = date !== undefined ? `/api/entry/summary?date=${date}` : "/api/entry/today";

import { DateTime } from "luxon";
import type { timeEntryType } from "~/types/timeEntry.interface";
import formatDuration from "~/utils/formatDuration";
const { data: entries, status, refresh } = useFetch<timeEntryType[]>(apiUrl);

const minimumMiniutes = ref(localStorage.getItem("minimumMiniutes") != null ? Number(localStorage.getItem("minimumMiniutes")) : 5);

watch(minimumMiniutes, (newValue: number) => {
	localStorage.setItem("minimumMiniutes", newValue.toString());
});

</script>
