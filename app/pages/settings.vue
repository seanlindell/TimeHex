<template>
	<div v-if="!loading">
		<h1>Settings</h1>
		<div>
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
		</div>
	</div>
</template>

<script lang="ts" setup>
import type { dataSettingsType } from "~~/shared/types/dataSettings.interface";
import type { dataTimezoneType } from "~~/shared/types/dataTimezone.interface";

const loading = ref(true);
const userSettings = ref({
	user_id: 0,
	timezone_id: 0,
	entry_fill_type: "end_time",
	goal_percentage_calculation_type: "weight_per_goal"
});
const timeZoneOptions = ref([{ id: 0, name: "Select a Timezone" }]);
const apiKeyResponse = ref("");

const entryBelongingOptions = 
[
	{ label: "The day the entry ends during", value: "end_time" },
	{ label: "The day the entry starts during", value: "start_time" },
	{ label: "Split the entry across the days", value: "split_time" }
]

const goalPercentageOptions = 
[
	{ label: "Give each goal equal weight by default", value: "weight_per_goal" },
	{ label: "Give each goal a weight based on minimum goal amount by default", value: "weight_per_minute" }
]

onMounted(async () => {
	userSettings.value = await $fetch<dataSettingsType>(`/api/user/settings`);
	timeZoneOptions.value = await $fetch<dataTimezoneType[]>(`/api/utilities/timezones`);

	loading.value = false;
});

async function save() {
	await $fetch(`/api/user/settings`, {
		method: "POST",
		body: {
			timeZoneId: userSettings.value.timezone_id,
			entryFillType: userSettings.value.entry_fill_type,
			percentage_calculation_type: userSettings.value.goal_percentage_calculation_type
		},
	});

	navigateTo("/dashboard");
}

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
		apiKeyResponse.value = "API Key cleared";
	} else {
		apiKeyResponse.value = "There was a problem, API Key not cleared";
	}
}
</script>

<style></style>
