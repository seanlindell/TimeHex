<template>
	<div v-if="!loading">
		<div class="m-4">
			<UForm :validate="validate" :state="formState" class="space-y-4" @submit="onSubmit">
				<div class="text-2xl">Settings</div>

				<UFormField label="Timezone" name="timezone" size="xl"> 
					<USelect v-model="formState.timezoneId" :items="timeZoneOptions" value-key="id" label-key="name" class="min-w-80" />
				</UFormField>
				<UFormField label="Entry Day Ownership" name="entryOwnership" size="xl">
					<USelect v-model="formState.entryOwnership" :items="entryBelongingOptions" value-key="value" label-key="label" class="min-w-80" />
				</UFormField>

				<UButton :loading="submitting" size="xl" class="cursor-pointer" type="submit">Save</UButton>
			</UForm>
		</div>
		<div class="m-4 space-y-1.5">
			<div class="text-2xl">API Access</div>
			<ULink>
				This will link to API documentation once it is available. Please ignore if you don't know what that means. :)
			</ULink>
			<div class="text-xs">
				If you generate an API key, copy it and keep it safe. You will not be able to see it again, and anyone with it will have access to your account.
			</div>

			<div class="flex flex-col gap-2 py-2">
				<div>
					<UButton size="xl" class="cursor-pointer" @click="newApiKey">
						Generate New API Key
					</UButton>
				</div>
				<div>
					<UButton size="xl" class="cursor-pointer" color="warning" @click="clearApiKey">
						Clear API Key
					</UButton>
				</div>
				<div class="text-2xl">
					{{ apiKeyResponse }}
				</div>
			</div>
		</div>
		<!-- <div>
			<h2>Timezone</h2>
			<select v-model="userSettings.timezone_id">
				<option disabled>Select a Timezone</option>
				<option
					v-for="option in timeZoneOptions"
					:key="option.id"
					:value="option.id"
				>
					{{ option.name }}
				</option>
			</select>
		</div>
		<div>
			<h2>What day should entires belong to?</h2>
			<URadioGroup v-model="userSettings.entry_fill_type" :items="entryBelongingOptions" />
		</div>
		<div>
			<h2>How should goal percentages be calculated?</h2>
			<URadioGroup v-model="userSettings.goal_percentage_calculation_type" :items="goalPercentageOptions" />
		</div>
		<div class="flex items-space-between gap-x-2">
			<h2>API Key</h2>
			<UButton class="cursor-pointer" @click="newApiKey"
				>Generate New API Key</UButton
			>
			<UButton class="cursor-pointer" color="warning" @click="clearApiKey"
				>Clear API Key</UButton
			>
			{{ apiKeyResponse }}
		</div>
		<div class="flex items-space-between gap-x-2">
			<UButton to="/dashboard">Cancel</UButton>
			<UButton class="cursor-pointer" @click="save">Save</UButton>
		</div> -->
	</div>
</template>

<script lang="ts" setup>
import type { FormError, FormSubmitEvent } from "@nuxt/ui";
import type { dataSettingsType } from "~~/shared/types/dataSettings.interface";
import type { dataTimezoneType } from "~~/shared/types/dataTimezone.interface";

const loading = ref(true);
const submitting = ref(false);

const formState = reactive<{
	timezoneId: number | undefined;
	entryOwnership: string | undefined;
}>({
	timezoneId: undefined,
	entryOwnership: undefined,
})

type Schema = typeof formState

function validate(state: Partial<Schema>): FormError[] {
  const errors = []
  if (!state.timezoneId) errors.push({ name: 'timezone', message: 'Required' })
  if (!state.entryOwnership) errors.push({ name: 'entryOwnership', message: 'Required' })
  return errors
}

async function onSubmit(event: FormSubmitEvent<Schema>) {
	submitting.value = true;
	const response = await $fetch(`/api/user/settings`, {
		method: "POST",
		body: {
			timeZoneId: event.data.timezoneId,
			entryFillType: event.data.entryOwnership,
		},
	});

	if (response.statusCode === 200) {
		submitting.value = false;
		navigateTo("/dashboard");
	}
}

// const userSettings = ref({
// 	user_id: 0,
// 	timezone_id: 0,
// 	entry_fill_type: "end_time",
// 	goal_percentage_calculation_type: "weight_per_goal"
// });
const timeZoneOptions = ref([{ id: 0, name: "Select a Timezone" }]);
const apiKeyResponse = ref("");

const entryBelongingOptions = 
[
	{ label: "The day the entry ends during", value: "end_time" },
	{ label: "The day the entry starts during", value: "start_time" },
	{ label: "Split the entry across the days", value: "split_time" }
]

// const goalPercentageOptions = 
// [
// 	{ label: "Give each goal equal weight by default", value: "weight_per_goal" },
// 	{ label: "Give each goal a weight based on minimum goal amount by default", value: "weight_per_minute" }
// ]

onMounted(async () => {
	const currentUserSettings = await $fetch<dataSettingsType>(`/api/user/settings`);
	timeZoneOptions.value = await $fetch<dataTimezoneType[]>(`/api/utilities/timezones`);

	formState.timezoneId = currentUserSettings.timezone_id;
	formState.entryOwnership = currentUserSettings.entry_fill_type;

	loading.value = false;
});

async function newApiKey() {
	const response = await $fetch(`/api/user/newApiKey`, {
		method: "POST",
	});

	apiKeyResponse.value = "New API Key: " + response;
}

async function clearApiKey() {
	const response = await $fetch(`/api/user/clearApiKey`, {
		method: "POST",
	});

	if (response.statusCode === 200) {
		apiKeyResponse.value = "API Key Cleared";
	} else {
		apiKeyResponse.value = "There was a problem, API Key not cleared";
	}
}
</script>

<style></style>
