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
				<UFormField label="Description" name="description" size="xl">
					<UInput v-model="formState.description" class="w-75"/>
				</UFormField>
			</div>
			<div class="flex flex-wrap gap-10">
				<UFormField label="Buckets" name="buckets" size="xl">
					<USelect v-model="formState.timeBucketIds" :items="buckets" :multiple="true" value-key="id" label-key="name" class="w-125" />
				</UFormField>
			</div>
			<UButton :loading="submitting" size="xl" class="cursor-pointer" type="submit" icon="heroicons:magnifying-glass">Query</UButton>
		</UForm>

		{{ queryResults }}
	</div>
</template>

<script setup lang="ts">
import type { FormError, FormSubmitEvent } from '@nuxt/ui';
import { DateTime } from 'luxon';

const buckets = ref([{ id: 0, name: "Test", code: "TES", color: "#FFFFFF" }]);
const queryResults = ref();

const submitting = ref(false);
const loading = ref(true);

const formState = reactive<{
	startTime: number;
	endTime: number;
	description: string | undefined;
	timeBucketIds: number[] | undefined;
}>({
	startTime: DateTime.now().startOf("month").toSeconds(),
	endTime: DateTime.now().toSeconds(),
	description: undefined,
	timeBucketIds: undefined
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

	const response = await $fetch("/api/query/custom", {
		method: "GET",
		params: {
			start: event.data.startTime,
			end: event.data.endTime,
			bucketIds: event.data.timeBucketIds,
			description: event.data.description
		}
	});

	queryResults.value = response;
	submitting.value = false;
}

onMounted(async () => {
	buckets.value = await $fetch("/api/bucket/all");

	loading.value = false;
});

</script>

<style lang="scss" scoped></style>
