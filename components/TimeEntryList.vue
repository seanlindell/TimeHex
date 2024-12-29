<template>
	<ClientOnly>
		<div>
			<div v-for="entry in entries" :key="entry.time_entries.id">
				<span :style="{ color: entry.time_buckets?.color }">
					{{ entry.time_buckets?.code }}
				</span>
				<span>
					- Duration: {{
						formatDuration(
							entry.time_entries.end_time - entry.time_entries.start_time,
						)
					}} :
					{{
					DateTime.fromSeconds(entry.time_entries.start_time).setLocale('en-US').toLocaleString(DateTime.TIME_WITH_SHORT_OFFSET)
					}}
					->
					{{
						DateTime.fromSeconds(entry.time_entries.end_time).setLocale('en-US').toLocaleString(DateTime.TIME_WITH_SHORT_OFFSET)
					}}
				</span>
				<UIcon @click="editEntry(entry)" name="i-heroicons:pencil-square" class="w-4 h-4" />
			</div>
		</div>
	</ClientOnly>
</template>

<script setup lang="ts">
// TODO: Move all item formatting to a util file. This is currently also used in the flow page
// TODO: Adjust .toLocaleString() use because it is causing hydration errors

import { DateTime } from 'luxon';
import formatDuration from "~/utils/formatDuration";
const { data: entries, refresh } = useFetch("/api/entry/today");

function editEntry(entry: any) {
	navigateTo(`/entry/${entry.time_entries.id}`);
}

</script>
