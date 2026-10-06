<template>
	<div v-if="!loading">
		<UForm :validate="validate" :state="formState" @submit="onSubmit">
			<CockpitFormShell :title="formState.id ? 'Edit entry' : 'New entry'" description="A block of time logged in a bucket.">
				<UFormField label="Bucket" name="bucket">
					<USelect v-model="formState.timeBucketId" :items="buckets" value-key="Id" label-key="Name" placeholder="Choose a bucket" class="w-full" />
				</UFormField>
				<UCheckbox v-model="includeDeletedBuckets" label="Include deleted buckets" />
				<UFormField label="Start" name="startTime">
					<InputTimestamp v-model="formState.startTime" />
				</UFormField>
				<UFormField label="End" name="endTime">
					<InputTimestamp v-model="formState.endTime" />
				</UFormField>
				<UFormField label="Description" name="description">
					<UInput v-model="formState.description" class="w-full" placeholder="What was this time for?" />
				</UFormField>
				<UFormField v-if="availableTags.length > 0" label="Tags" name="tags">
					<USelect v-model="formState.tags" :multiple="true" :items="availableTags" value-key="Id" label-key="Name" placeholder="Tags" class="w-full" />
					<div v-if="formState.tags.length > 0" class="flex gap-1.5 mt-2 flex-wrap">
						<span
							v-for="tag in formState.tags"
							:key="tag"
							class="readout inline-flex items-center gap-1 text-xs leading-none px-1.5 py-1 rounded-sm border"
							:style="{ color: getTagValue(tag)?.Color ?? undefined, borderColor: (getTagValue(tag)?.Color ?? '#888888') + '66' }"
						><Icon name="i-lucide-tag" :size="12" aria-hidden="true" />{{ getTagValue(tag)?.Code ?? "" }}</span>
					</div>
				</UFormField>

				<template #actions>
					<UButton :loading="submitting" type="submit">Save</UButton>
					<UButton color="neutral" variant="ghost" @click="router.back()">Cancel</UButton>
				</template>
				<template v-if="isExistingEntry" #danger>
					<ConfirmationPopup :title="'Delete Entry'" :body="'Are you sure you want to delete this entry?'" @confirm="async () => await deleteEntry()">
						<UButton color="error" variant="outline" icon="i-lucide-trash-2">Delete</UButton>
					</ConfirmationPopup>
				</template>
			</CockpitFormShell>
		</UForm>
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
