<template>
	<div v-if="!loading">
			<h1>Settings</h1>
			<div>
				<h2>Timezone</h2>
				<select v-model="userSettings.timezone_id">
          <option disabled>Select a Timezone</option>
					<option v-for="option in timeZoneOptions" :value="option.id" :key="option.id">
						{{ option.name }}
					</option>
				</select>
			</div>
      <div>
        <UButton @click="save">Save</UButton>
        <UButton to="/dashboard">Cancel</UButton>
      </div>
		</div>
</template>

<script lang="ts" setup>
const loading = ref(true);
const userSettings = ref({
  user_id: 0,
  timezone_id: 0,
});
const timeZoneOptions = ref([ { id: 0, name: "Select a Timezone" } ]);
const { loggedIn, user, session, fetch, clear } = useUserSession();

onMounted(async () => {
  userSettings.value = await $fetch(`/api/user/settings`);
  timeZoneOptions.value = await $fetch(`/api/utilities/timezones`);

  console.log(userSettings.value);

	loading.value = false;
});

async function save() {
  await $fetch(`/api/user/settings`, {
    method: "POST",
    body: {
      timeZoneId: userSettings.value.timezone_id,
    },
  });

  navigateTo("/dashboard");
}
</script>

<style></style>
