<template>
	<ClientOnly>
		<div>
			<div v-if="data?.time_flows.id">
				<span :style="{ color: data?.time_buckets?.color }">{{
					data?.time_buckets?.code
				}}</span>
				- {{ displayTime }}

				<br />

				<button @click="stopFlow">Stop Timer</button>
			</div>
			<div v-else>
				<h3>No Current Timer</h3>
			</div>
		</div>
	</ClientOnly>
</template>

<script lang="ts" setup>
import { useTimestamp } from "@vueuse/core";

function formatTwoDigits(number: number) {
	return number.toString().padStart(2, "0");
}

const timeStamp = useTimestamp();

const { data } = await useFetch("/api/flow/current");

const displayTime = computed(() => {
	if (!data.value) return "";

	const secondsDuration =
		timeStamp.value / 1000 - data.value.time_flows.start_time;
	const hoursDuration = secondsDuration / 3600;
	const minutesDuration = secondsDuration / 60;
	const hours = Math.floor(hoursDuration);
	const minutes = Math.floor(minutesDuration % 60);
	const seconds = Math.floor(secondsDuration % 60);

	return `${hours}:${formatTwoDigits(minutes)}:${formatTwoDigits(seconds)}`;
});

async function stopFlow() {
	const response = await $fetch("/api/flow/stop", {
		method: "POST",
	});

	await refreshNuxtData();
}
</script>

<style></style>
