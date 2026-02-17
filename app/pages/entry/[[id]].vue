<template>
	<div v-if="!loading">
		<div class="m-4">
			<UForm :validate="validate" :state="formState" class="space-y-4" @submit="onSubmit">
				<div class="text-2xl"> {{ formState.id ? "Edit Entry" : "Create Entry" }}</div>

				<div class="flex flex-wrap gap-10">
					<UFormField label="Bucket" name="bucket" size="xl">
						<USelect v-model="formState.timeBucketId" :items="buckets" value-key="id" label-key="name" class="w-75" />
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

				<div class="flex justify-between">
					<UButton :loading="submitting" size="xl" class="cursor-pointer" type="submit">Save</UButton>
					<ConfirmationPopup :title="'Delete Entry'" :body="'Are you sure you want to delete this entry?'" @confirm="async () => await deleteEntry()">
						<UButton size="xl" class="cursor-pointer" color="error">Delete</UButton>
					</ConfirmationPopup>
				</div>
			</UForm>
		</div>
	</div>
</template>

<script lang="ts" setup>
import type { FormError, FormSubmitEvent } from '@nuxt/ui';

const loading = ref(true);
const submitting = ref(false);

const includeDeletedBuckets = ref(false);
watch(includeDeletedBuckets, (newValue: boolean) => {
	if (newValue == true || loading.value) return;
	const bucket = activeBuckets.value.find((bucket) => bucket.id === formState.timeBucketId);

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

const activeBuckets = ref<dataTimeBucketType[]>([]);
const deletedBuckets = ref<dataTimeBucketType[]>([]);

const route = useRoute();
const router = useRouter();

const formState = reactive<{
	id: number | undefined;
	startTime: number;
	endTime: number;
	description: string | undefined;
	timeBucketId: number | undefined;
}>({
	id: undefined,
	startTime: 0,
	endTime: 0,
	description: undefined,
	timeBucketId: undefined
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

	const response = await $fetch("/api/entry/edit", {
		method: "POST",
		body: {
			id: event.data.id,
			timeBucketId: event.data.timeBucketId,
			startTime: event.data.startTime,
			endTime: event.data.endTime,
			description: event.data.description
		},
	});
	if (response.statusCode === 200) {
		submitting.value = false;
		router.back();
	}
}

async function deleteEntry() {
	const response = await $fetch("/api/entry/delete", {
		method: "POST",
		body: {
			id: formState.id,
		},
	});

	if (response.statusCode === 200) {
		router.back();
	}
}

onMounted(async () => {
	const existingEntry = await $fetch<timeEntryType>(`/api/entry/${route.params.id}`);
	activeBuckets.value = await $fetch("/api/bucket/all");
	deletedBuckets.value = await $fetch("/api/bucket/alldeleted");

	formState.id = existingEntry.id;
	formState.startTime = existingEntry.start_time;
	formState.endTime = existingEntry.end_time;
	formState.description = existingEntry.description;
	formState.timeBucketId = existingEntry.time_bucket_id;

	const isBucketDeleted = activeBuckets.value.find((bucket) => bucket.id === formState.timeBucketId) != undefined ? false : true;
	if (isBucketDeleted) {
		includeDeletedBuckets.value = true;
	}

	loading.value = false;
});
</script>

<style></style>
