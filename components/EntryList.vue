<template>
	<div>
		<div v-for="entry in entries">
			<span :style="{ color: entry.time_buckets?.color }">{{
				entry.time_buckets?.code
			}}</span>
			- Duration:
			{{
				formatDuration(
					entry.time_entries.end_time - entry.time_entries.start_time,
				)
			}}
			- Start:
			{{
				new Date(entry.time_entries.start_time * 1000).toLocaleString()
			}}
		</div>
	</div>
</template>

<script setup lang="ts">
// TODO: Move all item formatting to a util file. This is currently also used in the flow page
// TODO: Adjust .toLocaleString() use because it is causing hydration errors

function formatTwoDigits(number: number) {
	return number.toString().padStart(2, "0");
}

function formatDuration(duration: number) {
	const hours = Math.floor(duration / 3600);
	const minutes = Math.floor((duration % 3600) / 60);
	const seconds = Math.floor(duration % 60);

	return `${hours}:${formatTwoDigits(minutes)}:${formatTwoDigits(seconds)}`;
}

const { data: entries, refresh } = useFetch("/api/entry/today");
</script>
