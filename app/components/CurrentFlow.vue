<template>
	<ClientOnly>
		<div v-if="data?.Id" :style="borderStyle" class="p-1 rounded-xl border-3 m-0.1 min-w-70">
			<div class="flex justify-between gap-1.5 items-center">
				<div class="flex gap-3 items-center">
					<div class="text-3xl font-bold" :style="'color: ' + data?.TimeBucketColor">{{ data?.Code }}</div>
					
					<div class="flex flex-col">
						<div class="md:text-xl text-xs font-bold">{{ (data?.Description && data?.Description !== ''  ? data?.Description : data?.TimeBucketName) ?? '' }}</div>
						<div class="text-xl font-bold">{{ displayTime }}</div>
						<div v-if="flowTags.length" class="flex flex-wrap items-center gap-1 mt-0.5">
							<span
								v-for="tag in flowTags"
								:key="tag.Id"
								class="flex items-center gap-0.5 text-[10px] md:text-xs font-semibold leading-none px-1.5 py-0.5 rounded-full"
								:style="{ color: tag.Color, backgroundColor: tag.Color + '22' }"
							><Icon name="i-heroicons:tag-solid" class="shrink-0" />{{ tag.Code }}</span>
						</div>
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

import type { TabsItem } from "@nuxt/ui";
import { useTimestamp, useIntervalFn } from "@vueuse/core";
import type { Tag } from "~~/shared/types/service/Tag";
import type { Bucket } from "~~/shared/types/service/Bucket";
import type { CurrentFlowView } from "~~/shared/types/view/CurrentFlowView";
import type { IActionResult } from "~~/shared/types/view/interfaces/IActionResult";
import { haveSameTagIds } from "~/utils/tagIds";

const { run, watchFetchError, notifyError } = useApi();

const { data: buckets, error: bucketsError } = useFetch<Bucket[]>("/api/bucket/all");
watchFetchError(bucketsError, "Couldn't load buckets");
const { data: availableTags, error: tagsError } = useFetch<Tag[]>("/api/tag/all");
watchFetchError(tagsError, "Couldn't load tags");

// The readout only shows whole seconds, so tick once a second rather than on
// every animation frame (VueUse's default).
const timeStamp = useTimestamp({ interval: 1000 });
const currentTab = ref("");

const { data, refresh, error: flowError } = await useFetch<CurrentFlowView>("/api/flow/current");
watchFetchError(flowError, "Couldn't load current timer");

const open = ref(false);
const description = ref("");
const updateSubmitted = ref(false);
const suppressNextCloseUpdate = ref(false);
const stopSubmitted = ref(false);
const chosenTagIds = ref<number[]>([]);

watch(data, (newData, _oldData) => {
	description.value = newData?.Description ?? "";
	chosenTagIds.value = [...(newData?.Tags ?? [])];
});

watch(currentTab, (newTab, _oldTab) => {
	if (newTab === "0") {
		description.value = "";
		chosenTagIds.value = [];
	}
	else {
		description.value = data.value?.Description ?? "";
		chosenTagIds.value = [...(data.value?.Tags ?? [])];
	}
});

watch([description, chosenTagIds], () => {
	if (open.value && suppressNextCloseUpdate.value) {
		suppressNextCloseUpdate.value = false;
	}
}, { deep: true });

watch(open, (newOpen, _oldOpen) => {
	if (
		newOpen === false 
		&& (
			description.value !== (data.value?.Description ?? "")
			|| !haveSameTagIds(chosenTagIds.value, data.value?.Tags ?? [])
		)
		&& updateSubmitted.value === false
		&& suppressNextCloseUpdate.value === false
		&& currentTab.value == "1"
	) {
		updateTimerDescriptionOrTags(description.value, chosenTagIds.value);
	}
	if (newOpen === true) {
		chosenTagIds.value = [];
		description.value = "";
		updateSubmitted.value = false;
		suppressNextCloseUpdate.value = false;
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

const flowTags = computed(() => {
	const ids = data.value?.Tags ?? [];
	const all = availableTags.value ?? [];
	return ids
		.map((id) => all.find((tag) => tag.Id === id))
		.filter((tag): tag is Tag => tag != null);
});

const displayTime = computed(() => {
	if (!data.value || data.value.StartTime == null) return "";

	return formatFlowDuration(timeStamp.value, data.value.StartTime);
});

async function startNewTimer(bucketId: number) {
	updateSubmitted.value = true;

	const success = await submitFlowAction(
		"/api/flow/new",
		{
			timeBucketId: bucketId,
			description: description.value,
			newTags: chosenTagIds.value,
		},
		"Couldn't start timer",
	);

	if (success) {
		open.value = false;
		await refreshNuxtData();
	}
	else {
		updateSubmitted.value = false;
	}
}

async function replaceTimerBucket(bucketId: number) {
	updateSubmitted.value = true;

	const success = await submitFlowAction(
		"/api/flow/replace",
		{
			timeBucketId: bucketId,
			description: description.value,
			newTags: chosenTagIds.value,
		},
		"Couldn't update timer",
	);

	if (success) {
		open.value = false;
		await refreshNuxtData();
	}
	else {
		updateSubmitted.value = false;
		suppressNextCloseUpdate.value = true;
	}
}

async function updateTimerDescriptionOrTags(description: string, tags: number[]) {
	updateSubmitted.value = true;

	const success = await submitFlowAction(
		"/api/flow/replace",
		{
			timeBucketId: data.value?.TimeBucketId,
			description,
			newTags: tags,
		},
		"Couldn't update timer",
	);

	if (success) {
		await refreshNuxtData();
	}
	else {
		updateSubmitted.value = false;
	}
}

async function submitFlowAction(
	endpoint: string,
	body: Record<string, unknown> | undefined,
	errorTitle: string,
): Promise<boolean | undefined> {
	const response = await run(async () => {
		return await $fetch<IActionResult<null>>(endpoint, {
			method: "POST",
			...(body == null ? {} : { body }),
		});
	}, { errorTitle });

	if (response == null) return undefined;

	if (!response.Success) {
		notifyError(new Error(response.Message || "Please try again."), errorTitle);
		return false;
	}

	return true;
}

async function stopFlow() {
	if (stopSubmitted.value) return;

	stopSubmitted.value = true;
	updateSubmitted.value = true;

	try {
		const success = await submitFlowAction("/api/flow/stop", undefined, "Couldn't stop timer");

		if (success !== undefined) {
			await refreshNuxtData();
		}
	}
	finally {
		stopSubmitted.value = false;
		updateSubmitted.value = false;
	}
}

const borderStyle = computed(() => ({
  borderColor: data?.value?.TimeBucketColor ?? '#000000',
}));
</script>

<style></style>
