<template>
	<div v-if="!loading" class="m-4">		
		<div class="text-2xl mb-4"> Custom Query </div>

		<UForm :validate="validate" :state="formState" class="space-y-4" @submit="onSubmit">
			<div class="flex flex-wrap gap-10">
				<UFormField label="Start Time" name="startTime" size="xl">
					<InputTimestamp v-model="formState.startTime" />
				</UFormField>
				<UFormField label="End Time" name="endTime" size="xl">
					<InputTimestamp v-model="formState.endTime" />
				</UFormField>
			</div>
			<div class="flex flex-wrap gap-10">
				<UFormField label="Min Duration" name="minDuration" size="xl">
					<InputDuration v-model="formState.minDuration" />
				</UFormField>
				<UFormField label="Max Duration" name="maxDuration" size="xl">
					<InputDuration v-model="formState.maxDuration" />
				</UFormField>
				<UFormField label="Description" name="description" size="xl">
					<UInput v-model="formState.description" class="w-75"/>
				</UFormField>
			</div>
			<div class="flex flex-wrap gap-10">
				<UFormField label="Buckets" name="buckets" size="xl">
					<USelect v-model="formState.timeBucketIds" :items="buckets" :multiple="true" value-key="Id" label-key="Name" class="md:w-125 w-80" />
				</UFormField>
				<UFormField label="Include Deleted Buckets" name="includeDeletedBuckets" size="xl">
					<UCheckbox v-model="includeDeletedBuckets" size="xl"/>
				</UFormField>
			</div>
			<div v-if="activeTags.length > 0">
				<UFormField label="Tags" name="tags" size="xl">
					<USelect v-model="formState.tagIds" :multiple="true" :items="activeTags" value-key="Id" label-key="Name" size="xl" placeholder="Tags" class="w-80" />
				</UFormField>
			</div>
			<UButton :loading="submitting" size="xl" class="cursor-pointer" type="submit" icon="heroicons:magnifying-glass">Query</UButton>
		</UForm>

		<div v-if="queryResults != null">
			<div :style="{'borderColor': customColor as string}" class="p-2 rounded-xl border-6 m-3 space-y-3">
				<div class="text-6xl font-bold text-center" :style="{'color': customColor as string}">Query Results</div>
				<div class="text-4xl text-center">Total Entries: <span class="font-bold">{{ queryResults.entryCount }}</span></div>
				<div class="text-4xl text-center">Total Duration: <span class="font-bold">{{ queryResults.formattedDuration }}</span></div>
				<div class="flex items-center justify-center gap-2">
					<h2 class="text-2xl font-h2ld text-center">All Entries in Query</h2>
					<UIcon 
						name="i-heroicons:chevron-down" 
						size="35"
						:class="[
							'transition-transform duration-300 cursor-pointer',
							entriesPannelOpen ? 'rotate-180' : 'rotate-0'
						]"
						@click="toggleEntriesPannel"
					/>
				</div>
				<UCollapsible :open="entriesPannelOpen" :unmount-on-hide="false">
					<template #content>
						<div class="flex flex-wrap gap-4 justify-center">
							<div 
								v-for="entry in queryResults.query" 
								:key="entry.id" 
								:style="{borderColor: entry.time_bucket_color}" 
								class="md:p-2 p-1 rounded-xl md:border-4 border-2 text-center hover:bg-elevated cursor-pointer"
								@click="navigateTo(`/entry/${entry.id}`)"
							>
								<span class="md:text-5xl text-lg font-bold" :style="'color: ' + entry.time_bucket_color">{{ entry.time_bucket_code }}: </span>
								<span class="md:text-5xl text-lg font-bold" :style="'color: ' + entry.time_bucket_color">{{ formatDuration(entry.end_time - entry.start_time) }}</span>
							</div>
						</div>
					</template>
				</UCollapsible>
			</div>
		</div>
	</div>
</template>

<script setup lang="ts">
import type { FormError, FormSubmitEvent } from '@nuxt/ui';
import { DateTime } from 'luxon';
import type { Tag } from "~~/shared/types/service/Tag";
import type { Bucket } from "~~/shared/types/service/Bucket";

interface QueryResult {
	query: timeEntryType[];
	entryCount: number;
	totalDuration: number;
	formattedDuration: string;
};

const includeDeletedBuckets = ref(false);
watch(includeDeletedBuckets, (newValue: boolean) => {
	if (newValue == true || loading.value || formState.timeBucketIds == undefined) return;
	sessionStorage.setItem("includeDeletedBucketsInCustomQuery", newValue.toString());
	formState.timeBucketIds = formState.timeBucketIds.filter((bucket) => activeBuckets.value.find((activeBucket) => activeBucket.Id === bucket));
});

const buckets = computed(() => {
	if (includeDeletedBuckets.value) {
		return activeBuckets.value.concat(deletedBuckets.value);
	}
	else {
		return activeBuckets.value;
	}
});

const activeBuckets = ref<Bucket[]>([]);
const deletedBuckets = ref<Bucket[]>([]);
const activeTags = ref<Tag[]>([]);
const queryResults = ref<QueryResult | null>(null);

const submitting = ref(false);
const loading = ref(true);

const entriesPannelOpen = ref(false);
function toggleEntriesPannel() {
	entriesPannelOpen.value = !entriesPannelOpen.value;
}

const formState = reactive<{
	startTime: number;
	endTime: number;
	description: string | undefined;
	timeBucketIds: number[] | undefined;
	minDuration: number;
	maxDuration: number;
	tagIds: number[];
}>({
	startTime: DateTime.now().startOf("month").toSeconds(),
	endTime: DateTime.now().endOf("month").toSeconds(),
	description: undefined,
	timeBucketIds: undefined,
	minDuration: 0,
	maxDuration: 23 * 60 * 60 + 59 * 60 + 59,
	tagIds: []
})

type Schema = typeof formState

function validate(state: Partial<Schema>): FormError[] {
  const errors = []
  if (!state.startTime) errors.push({ name: 'startTime', message: 'Required' })
  if (!state.endTime) errors.push({ name: 'endTime', message: 'Required' })
  if (errors.length > 0) return errors;
  // eslint-disable-next-line @typescript-eslint/ban-ts-comment
  // @ts-ignore
  if (state.startTime > state.endTime) {
	  errors.push({ name: 'startTime', message: 'Start time must be before end time' })
	  errors.push({ name: 'endTime', message: 'Start time must be before end time' })
  }
  return errors
}

async function onSubmit(event: FormSubmitEvent<Schema>) {
	submitting.value = true;
	entriesPannelOpen.value = false;

	const response = await $fetch<QueryResult>("/api/query/custom", {
		method: "GET",
		params: {
			start: event.data.startTime,
			end: event.data.endTime,
			bucketIds: event.data.timeBucketIds,
			description: event.data.description,
			minDuration: event.data.minDuration,
			maxDuration: event.data.maxDuration,
			tagIds: event.data.tagIds
		}
	});

	queryResults.value = response;
	submitting.value = false;
}

function hexToRgb(hex: string | null) {
  if (hex == null) return null;
  const result = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex);
  return result ? {
    r: parseInt(result[1]!, 16),
    g: parseInt(result[2]!, 16),
    b: parseInt(result[3]!, 16)
  } : null;
}

function rgbToHex(r: number, g: number, b: number) {
  return "#" + (1 << 24 | r << 16 | g << 8 | b).toString(16).slice(1);
}

const customColor = computed(() => {
	if (queryResults.value == null || queryResults.value.query.length === 0) {
		return null;
	}

	const rgbTotals = queryResults.value.query.reduce((acc, entry) => {
		const currentRgb = hexToRgb(entry.time_bucket_color);
		if (currentRgb == null) return acc;
		return {
			r: acc.r + currentRgb.r,
			g: acc.g + currentRgb.g,
			b: acc.b + currentRgb.b
		};
	}, { r: 0, g: 0, b: 0 });

	return rgbToHex(
		rgbTotals.r / queryResults.value.query.length, 
		rgbTotals.g / queryResults.value.query.length, 
		rgbTotals.b / queryResults.value.query.length
	)
});

watch(formState, (newValue: Schema) => {
	sessionStorage.setItem("customQuery", JSON.stringify(newValue));
});

onMounted(async () => {
	loading.value = true;
	activeBuckets.value = await $fetch<Bucket[]>("/api/bucket/all");
	deletedBuckets.value = await $fetch<Bucket[]>("/api/bucket/alldeleted");

	activeTags.value = await $fetch<Tag[]>("/api/tag/all");
	
	if (sessionStorage.getItem("includeDeletedBucketsInCustomQuery") != null) {
		includeDeletedBuckets.value = sessionStorage.getItem("includeDeletedBucketsInCustomQuery") == "true";
	}

	if (sessionStorage.getItem("customQuery") != null) {
		const parsedFormstate = JSON.parse(sessionStorage.getItem("customQuery") ?? "") as Schema;
		formState.startTime = parsedFormstate.startTime;
		formState.endTime = parsedFormstate.endTime;
		formState.timeBucketIds = parsedFormstate.timeBucketIds;
		formState.description = parsedFormstate.description;
		formState.minDuration = parsedFormstate.minDuration;
		formState.maxDuration = parsedFormstate.maxDuration;


		formState.tagIds = parsedFormstate.tagIds;
		formState.tagIds = formState.tagIds.filter((tag) => activeTags.value.find((activeTag) => activeTag.Id === tag));
	}

	loading.value = false;
});

</script>

<style lang="scss" scoped></style>
