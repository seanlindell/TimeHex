<template>
	<ClientOnly>
		<div v-if="data?.id" :style="borderStyle" class="p-1 rounded-xl border-3 m-0.1 min-w-70">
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
						<div class="flex items-center hover:bg-elevated rounded-sm"> 
							<Icon class="cursor-pointer" name="i-heroicons:pencil-square" :size="38" />
						</div>
						<template #content>
							<div class="md:w-120 w-90">
								<UTabs v-model="currentTab" size="xl" :items="tabItems" class="p-2"> 
									<template #new >
										<div class="flex flex-col gap-3.5">
											<UInput v-model="description" size="xl" placeholder="Description" class="mt-2" />
											<USelect v-if="availableTags != undefined && availableTags.length > 0" v-model="chosenTagIds" :multiple="true" :items="availableTags" value-key="Id" label-key="Name" size="xl" placeholder="Tags" /> 
											<BucketSelector :buckets="buckets" @bucket-selected="(bucketId: number) => startNewTimer(bucketId)" />
										</div>
									</template>

									<template #adjust >
										<div class="flex flex-col gap-3.5">
											<UInput v-model="description" size="xl" placeholder="Description" class="mt-2" />
											<USelect v-if="availableTags != undefined && availableTags.length > 0" v-model="chosenTagIds" :multiple="true" :items="availableTags" value-key="Id" label-key="Name" size="xl" placeholder="Tags" /> 
											<BucketSelector :buckets="buckets" @bucket-selected="(bucketId: number) => replaceTimerBucket(bucketId)" />
										</div>
									</template>
								</UTabs>
							</div>
						</template>
					</UPopover>
					<div class="flex items-center hover:bg-elevated rounded-sm">
						<Icon class="cursor-pointer" name="i-heroicons:stop-circle" :size="38" @click="stopFlow" />
					</div>
				</div>
			</div>
		</div>
		<div v-else class="flex gap-3 items-center">
			<h3>No Current Timer</h3>
			<UPopover>
				<div class="flex items-center hover:bg-elevated rounded-sm">
					<Icon class="cursor-pointer" name="i-heroicons:plus-circle" :size="38" />
				</div>
				<template #content>
					<div class="md:w-120 w-90 p-2">
						<div class="text-3xl font-bold">New Timer</div>
						<div class="flex flex-col gap-3.5">
							<UInput v-model="description" size="xl" placeholder="Description" class="mt-2" />
							<USelect v-model="chosenTagIds" :multiple="true" :items="availableTags" value-key="Id" label-key="Name" size="xl" placeholder="Tags" /> 
							<BucketSelector :buckets="buckets" @bucket-selected="(bucketId: number) => startNewTimer(bucketId)" />
						</div>
					</div>
				</template>
			</UPopover>
		</div>
	</ClientOnly>
</template>

<script lang="ts" setup>

// TODO: Breakout timer into separate component to avaoid the rest re-rendering each second

import type { TabsItem } from "@nuxt/ui";
import { useTimestamp, useIntervalFn } from "@vueuse/core";
import type { Tag } from "~~/shared/types/service/Tag";
import type { Bucket } from "~~/shared/types/service/Bucket";

const { data: buckets } = useFetch<Bucket[]>("/api/bucket/all");
const { data: availableTags } = useFetch<Tag[]>("/api/tag/all");

function formatTwoDigits(number: number) {
	return number.toString().padStart(2, "0");
}

const timeStamp = useTimestamp();
const currentTab = ref("");

const { data, refresh } = await useFetch("/api/flow/current");

const open = ref(false);
const description = ref("");
const updateSubmitted = ref(false);
const chosenTagIds = ref<number[]>([]);

watch(data, (newData, _oldData) => {
	description.value = newData?.description ?? "";
	chosenTagIds.value = newData?.tags ?? [];
});

watch(currentTab, (newTab, _oldTab) => {
	if (newTab === "0") {
		description.value = "";
		chosenTagIds.value = [];
	}
	else {
		description.value = data.value?.description ?? "";
		chosenTagIds.value = data.value?.tags ?? [];
	}
});

watch(open, (newOpen, _oldOpen) => {
	if (
		newOpen === false 
		&& (
			description.value !== data.value?.description 
			|| chosenTagIds.value.length !== data.value?.tags.length
		)
		&& updateSubmitted.value === false
		&& currentTab.value == "1"
	) {
		updateTimerDescriptionOrTags(description.value, chosenTagIds.value);
	}
	if (newOpen === true) {
		chosenTagIds.value = [];
		description.value = "";
		updateSubmitted.value = false;
		currentTab.value = "0";
	}
});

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

defineShortcuts({
  meta_s: () => open.value = true,
});

useIntervalFn(() => {
	if (open.value === false)
		refresh();
}, 30000);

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
	updateSubmitted.value = true;

	await $fetch("/api/flow/new", {
		method: "POST",
		body: {
			timeBucketId: bucketId,
			description: description.value,
			newTags: chosenTagIds.value,
		},
	});

	open.value = false;

	await refreshNuxtData();
}

async function replaceTimerBucket(bucketId: number) {
	updateSubmitted.value = true;

	await $fetch("/api/flow/replace", {
		method: "POST",
		body: {
			timeBucketId: bucketId,
			description: description.value,
			newTags: chosenTagIds.value,
		},
	});

	open.value = false;

	await refreshNuxtData();
}

async function updateTimerDescriptionOrTags(description: string, tags: number[]) {
	updateSubmitted.value = true;

	await $fetch("/api/flow/replace", {
		method: "POST",
		body: {
			timeBucketId: data?.value?.time_bucket_id,
			description: description,
			newTags: tags,
		},
	});

	await refreshNuxtData();
}

async function stopFlow() {
	updateSubmitted.value = true;

	await $fetch("/api/flow/stop", {
		method: "POST",
	});

	await refreshNuxtData();
	updateSubmitted.value = false;
}

const borderStyle = computed(() => ({
  borderColor: data?.value?.time_bucket_color ?? '#000000',
}));
</script>

<style></style>
