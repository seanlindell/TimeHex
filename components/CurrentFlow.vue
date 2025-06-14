<template>
	<ClientOnly>
		<div :style="borderStyle" class="p-1 rounded-xl border-3 m-0.1 min-w-70" v-if="data?.id">
			<div class="flex justify-between gap-1.5 items-center">
				<div class="flex gap-3 items-center">
					<div class="text-3xl font-bold" :style="'color: ' + data?.time_bucket_color">{{ data?.code }}</div>
					
					<div class="flex flex-col">
						<div class="md:text-xl text-xs font-bold">{{ (data?.description !== '' ? data?.description : data?.time_bucket_name) ?? '' }}</div>
						<div class="text-xl font-bold">{{ displayTime }}</div>
					</div>
					
				</div>
				<div class="flex gap-1 justify-end items-center">
					<Icon class="cursor-pointer" name="i-heroicons:pencil-square" :size="38" @click="" />
					<Icon class="cursor-pointer" name="i-heroicons:stop-circle" :size="38" @click="stopFlow" />
				</div>
			</div>
		</div>
		<!-- <div v-if="data?.id" class="flex justify-between align-center">
			<div>
				<span :style="{ color: data?.time_bucket_color }">
					{{data?.code}}
				</span>
				<span>
					- {{ displayTime }}
				</span>
			</div>
			<div>
				<Button @click="stopFlow">Stop Timer</Button>
			</div>
		</div> -->
		<div v-else>
			<h3>No Current Timer</h3>
		</div>
	</ClientOnly>
</template>

<script lang="ts" setup>
import Button from "@nuxt/ui/runtime/components/Button.vue";
import { useTimestamp } from "@vueuse/core";

function formatTwoDigits(number: number) {
	return number.toString().padStart(2, "0");
}

const timeStamp = useTimestamp();

const { data } = await useFetch("/api/flow/current");

const displayTime = computed(() => {
	if (!data.value || data.value.start_time == null) return "";

	const secondsDuration = timeStamp.value / 1000 - data.value.start_time;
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

const borderStyle = computed(() => ({
  borderColor: data?.value?.time_bucket_color ?? '#000000',
}));
</script>

<style></style>
