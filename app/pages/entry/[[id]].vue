<template>
	<div v-if="!loading">
		<div class="m-4">
			<UForm :validate="validate" :state="formState" class="space-y-4" @submit="onSubmit">
				<h1 class="text-2xl">{{ formState.id ? "Edit Entry" : "Create Entry" }}</h1>

				<div class="flex flex-wrap gap-10">
					<UFormField label="Bucket" name="bucket" size="xl">
						<USelect v-model="formState.timeBucketId" :items="buckets" value-key="Id" label-key="Name" class="w-75" />
					</UFormField>
					<UFormField label="Include Deleted Buckets" size="xl">
						<UCheckbox v-model="includeDeletedBuckets" size="xl"/>
					</UFormField>
				</div>
				<UFormField label="Start Time" name="startTime" size="xl">
					<InputTimestamp v-model="formState.startTime" />
				</UFormField>
				<UFormField label="End Time" name="endTime" size="xl">
					<InputTimestamp v-model="formState.endTime" />
				</UFormField>
				<UFormField label="Description" name="description" size="xl">
					<UInput v-model="formState.description" />
				</UFormField>
				<UFormField v-if="availableTags.length > 0" label="Tags" name="tags" size="xl">
					<USelect v-model="formState.tags" :multiple="true" :items="availableTags" value-key="Id" label-key="Name" class="w-75" />

					<div class="flex gap-3 mt-4 flex-wrap">
						<span v-for="tag in formState.tags" :key="tag">
							<div :style="{ color: getTagValue(tag)?.Color ?? '#FFFFFF' }" class="text-3xl font-bold border-3 p-2 rounded-2xl text-center hover:bg-elevated cursor-pointer">
								{{ getTagValue(tag)?.Name ?? "" }}
								<Icon :style="{color: getTagValue(tag)?.Color ?? '#FFFFFF'}" class="cursor-pointer" name="i-lucide-tag" :size="22" />
							</div>
						</span>
					</div>
				</UFormField>

				<div class="flex justify-between">
					<UButton :loading="submitting" size="xl" class="cursor-pointer" type="submit">Save</UButton>
					<ConfirmationPopup :title="'Delete Entry'" :body="'Are you sure you want to delete this entry?'" @confirm="async () => await deleteEntry()">
						<UButton v-if="isExistingEntry" size="xl" class="cursor-pointer" color="error">Delete</UButton>
					</ConfirmationPopup>
				</div>
			</UForm>
		</div>
	</div>
</template>

<script lang="ts" setup>
import type { FormError, FormSubmitEvent } from '@nuxt/ui';
import type { EditEntryView } from "~~/shared/types/view/EditEntryView";
import type { IActionResult } from '~~/shared/types/view/interfaces/IActionResult';
import type { Tag } from "~~/shared/types/service/Tag";
import type { Bucket } from "~~/shared/types/service/Bucket";
import { editableDuration, entryIntervalProblem } from "~~/shared/utils/entryBounds";

const loading = ref(true);
const submitting = ref(false);

const { run, notifyError } = useApi();

const includeDeletedBuckets = ref(false);
watch(includeDeletedBuckets, (newValue: boolean) => {
	if (newValue == true || loading.value) return;
	const bucket = activeBuckets.value.find((bucket) => bucket.Id === formState.timeBucketId);

	if (bucket == undefined) {
		formState.timeBucketId = undefined;
	}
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
const availableTags = ref<Tag[]>([]);

const route = useRoute();
const router = useRouter();

const isExistingEntry = computed(() => route.params.id != undefined && route.params.id != null && route.params.id !== "");

// The times an existing entry was loaded with: the server holds an edit to the
// entry bounds only when it moves the entry, and so does the form.
const loadedTimes = ref<{ startTime: number; endTime: number } | null>(null);

const formState = reactive<{
	id: number | undefined;
	startTime: number;
	endTime: number;
	description: string | undefined;
	timeBucketId: number | undefined;
	tags: number[];
}>({
	id: undefined,
	startTime: 0,
	endTime: 0,
	description: undefined,
	timeBucketId: undefined,
	tags: []
})

type Schema = typeof formState

function validate(state: Partial<Schema>): FormError[] {
	// Editing keeps the entry's existing (possibly absent) bucket, but a new entry needs one.
	const bucketErrors: FormError[] = !isExistingEntry.value && !state.timeBucketId
		? [{ name: 'bucket', message: 'Required' }]
		: [];
	const errors = validateTimeRange(state, bucketErrors);
	if (errors.length > 0) return errors;

	const moved = loadedTimes.value == null
		|| state.startTime !== loadedTimes.value.startTime
		|| state.endTime !== loadedTimes.value.endTime;
	const longestAllowed = loadedTimes.value == null
		? undefined
		: editableDuration(loadedTimes.value.startTime, loadedTimes.value.endTime);
	const problem = moved
		? entryIntervalProblem(state.startTime, state.endTime, Math.floor(Date.now() / 1000), longestAllowed)
		: null;
	return problem == null ? [] : [{ name: "endTime", message: problem }];
}

async function onSubmit(event: FormSubmitEvent<Schema>) {
	const response = await run(async () => {
		if (!event.data.id) {
			return await $fetch<IActionResult<number | null>>("/api/entry/create", {
				method: "POST",
				body: {
					timeBucketId: event.data.timeBucketId,
					startTime: event.data.startTime,
					endTime: event.data.endTime,
					description: event.data.description,
					newTags: event.data.tags
				},
			});
		}
		// A metadata-only edit sends no times, so it cannot put back times
		// another tab changed since the form loaded (or be refused for them).
		// Changing either time sends both, the pair the form validated, rather
		// than one the server would pair with a stored value nobody checked.
		const timesChanged = event.data.startTime !== loadedTimes.value?.startTime
			|| event.data.endTime !== loadedTimes.value?.endTime;
		return await $fetch<IActionResult<null>>("/api/entry/edit", {
			method: "POST",
			body: {
				id: event.data.id,
				timeBucketId: event.data.timeBucketId,
				...(timesChanged ? { startTime: event.data.startTime, endTime: event.data.endTime } : {}),
				description: event.data.description,
				newTags: event.data.tags
			},
		});
	}, { pending: submitting, errorTitle: "Couldn't save entry" });

	if (response?.Success) {
		await refreshNuxtData();
		router.back();
	} else if (response != null) {
		// A refusal (the entry changed elsewhere, or a bound) keeps the form
		// open with the reason, rather than doing nothing.
		notifyError(response.Message || "Please try again.", "Couldn't save entry");
	}
}

async function deleteEntry() {
	const response = await run(
		() => $fetch<IActionResult<null>>("/api/entry/delete", {
			method: "POST",
			body: {
				id: formState.id,
			},
		}),
		{ errorTitle: "Couldn't delete entry" }
	);

	if (response?.Success) {
		router.back();
	}
}

onMounted(() => run(async () => {
	activeBuckets.value = await $fetch<Bucket[]>("/api/bucket/all");
	deletedBuckets.value = await $fetch<Bucket[]>("/api/bucket/alldeleted");
	availableTags.value = await $fetch<Tag[]>("/api/tag/all");

	if (!isExistingEntry.value) {
		const now = Math.floor(Date.now() / 1000);
		formState.startTime = now - 3600;
		formState.endTime = now;
		return;
	}

	const existingEntry = await $fetch<EditEntryView>(`/api/entry/${route.params.id}`);

	formState.id = existingEntry.Id;
	formState.startTime = existingEntry.StartTime;
	formState.endTime = existingEntry.EndTime;
	loadedTimes.value = { startTime: existingEntry.StartTime, endTime: existingEntry.EndTime };
	formState.description = existingEntry.Description;
	formState.timeBucketId = existingEntry.TimeBucketId;

	formState.tags = existingEntry.TagIds;

	const isBucketDeleted = activeBuckets.value.find((bucket) => bucket.Id === formState.timeBucketId) != undefined ? false : true;
	if (isBucketDeleted) {
		includeDeletedBuckets.value = true;
	}
}, { pending: loading, errorTitle: "Couldn't load entry" }));

function getTagValue(tagId: number | undefined) {
	if (tagId == null) return null;
	return availableTags.value.find((tag) => tag.Id === tagId);
}

</script>

<style></style>
