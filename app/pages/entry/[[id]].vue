<template>
	<div v-if="!loading">
		<div class="m-4">
			<UForm :validate="validate" :state="formState" class="space-y-4" @submit="onSubmit">
				<div class="text-2xl"> {{ formState.id ? "Edit Entry" : "Create Entry" }}</div>

				<div class="flex flex-wrap gap-10">
					<UFormField label="Bucket" name="bucket" size="xl">
						<USelect v-model="formState.timeBucketId" :items="buckets" value-key="Id" label-key="Name" class="w-75" />
					</UFormField>
					<UFormField label="Include Deleted Buckets" name="includeDeletedBuckets" size="xl">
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
								<Icon :style="{color: getTagValue(tag)?.Color ?? '#FFFFFF'}" class="cursor-pointer" name="i-heroicons:tag-solid" :size="22" />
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

const loading = ref(true);
const submitting = ref(false);

const { run } = useApi();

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
  const errors = []
  if (!state.startTime) errors.push({ name: 'startTime', message: 'Required' })
  if (!state.endTime) errors.push({ name: 'endTime', message: 'Required' })
  // Editing keeps the entry's existing (possibly absent) bucket, but a new entry needs one.
  if (!isExistingEntry.value && !state.timeBucketId) errors.push({ name: 'bucket', message: 'Required' })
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
		return await $fetch<IActionResult<null>>("/api/entry/edit", {
			method: "POST",
			body: {
				id: event.data.id,
				timeBucketId: event.data.timeBucketId,
				startTime: event.data.startTime,
				endTime: event.data.endTime,
				description: event.data.description,
				newTags: event.data.tags
			},
		});
	}, { pending: submitting, errorTitle: "Couldn't save entry" });

	if (response?.Success) {
		await refreshNuxtData();
		router.back();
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
