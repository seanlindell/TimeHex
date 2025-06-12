<template>
	<ClientOnly>
		<div>
			<div v-for="entry in entries" :key="entry.id">
				<EntryBlock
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

import { DateTime } from "luxon";
import formatDuration from "~/utils/formatDuration";
const { data: entries, status, refresh } = useFetch("/api/entry/today");
</script>
