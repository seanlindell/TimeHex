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
					<UPopover v-model:open="open">
						<Icon class="cursor-pointer" name="i-heroicons:pencil-square" :size="38" />
						<template #content>
							<div class="md:w-120 w-90">
								<UTabs :items="tabItems" class="p-2"> 
									<template #new >
										<div>
											<BucketSelector @bucketSelected="(bucketId: number) => startNewTimer(bucketId)" :buckets="buckets" />
										</div>
									</template>

									<template #adjust >
										<div>
											<BucketSelector @bucketSelected="(bucketId: number) => replaceTimerBucket(bucketId)" :buckets="buckets" />
										</div>
									</template>
								</UTabs>
							</div>
						</template>
					</UPopover>

					<Icon class="cursor-pointer" name="i-heroicons:stop-circle" :size="38" @click="stopFlow" />
				</div>
			</div>
		</div>
		<div class="flex gap-3 items-center" v-else>
			<h3>No Current Timer</h3>
			<UPopover>
				<Icon class="cursor-pointer" name="i-heroicons:plus-circle" :size="38" />
				<template #content>
					<div class="w-120">
						<div>
							<BucketSelector @bucketSelected="(bucketId: number) => startNewTimer(bucketId)" :buckets="buckets" />
						</div>
					</div>
				</template>
			</UPopover>
		</div>
	</ClientOnly>
</template>

<script lang="ts" setup>
import type { TabsItem } from "@nuxt/ui";
import { useTimestamp, useIntervalFn } from "@vueuse/core";

const { data: buckets, refresh: refreshBuckets } = useFetch<timeBucketType[]>("/api/bucket/all");

function formatTwoDigits(number: number) {
	return number.toString().padStart(2, "0");
}

const timeStamp = useTimestamp();

const { data, refresh } = await useFetch("/api/flow/current");

const tabItems = ref<TabsItem[]>([
  {
    label: 'New Timer',
    icon: 'i-heroicons:plus',
    slot: 'new'
  },
  {
    label: 'Adjust Timer',
    icon: 'i-heroicons:pencil-square',
    slot: 'adjust'
  }
]);

const open = ref(false);

defineShortcuts({
  meta_s: () => open.value = true,
});

useIntervalFn(refresh, 30000);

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

async function startNewTimer(bucketId: number) {
	const response = await $fetch("/api/flow/new", {
		method: "POST",
		body: {
			timeBucketId: bucketId,
		},
	});

	open.value = false;

	await refreshNuxtData();
}

async function replaceTimerBucket(bucketId: number) {
	const response = await $fetch("/api/flow/replace", {
		method: "POST",
		body: {
			timeBucketId: bucketId,
		},
	});

	open.value = false;

	await refreshNuxtData();
}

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
