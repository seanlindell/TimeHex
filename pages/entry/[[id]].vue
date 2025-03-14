<template>
  
  <div v-if="!loading">
    Edit Entry
    <div>
      <USelect :items="buckets" value-key="id" label-key="name" v-model="entry.time_bucket_id"></USelect>
    </div>
    <div class="my-3">
      <UInput type="number" v-model="entry.start_time" > 
        <label class="pointer-events-none absolute left-0 -top-2.5 text-(--ui-text-highlighted) text-xs font-medium px-1.5 transition-all peer-focus:-top-2.5 peer-focus:text-(--ui-text-highlighted) peer-focus:text-xs peer-focus:font-medium peer-placeholder-shown:text-sm peer-placeholder-shown:text-(--ui-text-dimmed) peer-placeholder-shown:top-1.5 peer-placeholder-shown:font-normal">
          <span class="inline-flex bg-(--ui-bg) px-1">Start Time</span>
        </label>
      </UInput>
    </div>
    <div class="my-3">
      <UInput type="number" v-model="entry.end_time" > 
        <label class="pointer-events-none absolute left-0 -top-2.5 text-(--ui-text-highlighted) text-xs font-medium px-1.5 transition-all peer-focus:-top-2.5 peer-focus:text-(--ui-text-highlighted) peer-focus:text-xs peer-focus:font-medium peer-placeholder-shown:text-sm peer-placeholder-shown:text-(--ui-text-dimmed) peer-placeholder-shown:top-1.5 peer-placeholder-shown:font-normal">
          <span class="inline-flex bg-(--ui-bg) px-1">End Time</span>
        </label>
      </UInput>
    </div>
    <div class="my-3">
      <UInput v-model="entry.description" > 
        <label class="pointer-events-none absolute left-0 -top-2.5 text-(--ui-text-highlighted) text-xs font-medium px-1.5 transition-all peer-focus:-top-2.5 peer-focus:text-(--ui-text-highlighted) peer-focus:text-xs peer-focus:font-medium peer-placeholder-shown:text-sm peer-placeholder-shown:text-(--ui-text-dimmed) peer-placeholder-shown:top-1.5 peer-placeholder-shown:font-normal">
          <span class="inline-flex bg-(--ui-bg) px-1">Description</span>
        </label>
      </UInput>
    </div>
    <UButton @click="save">Save</UButton>
    <UButton color="warning" @click="cancel">Cancel</UButton>
  </div>
</template>

<script lang="ts" setup>
const loading = ref(true);
const entry = ref({
  id: 0,
  start_time: 0,
  end_time: 0,
  description: "",
  time_bucket_id: 0,
});

const buckets = ref([
  { id: 0, name: "", code: "all_days", color: "#FFFFFF" },
]);

const route = useRoute();

onMounted(async () => {
  entry.value = await $fetch(`/api/entry/${route.params.id}`);
  buckets.value = await $fetch("/api/bucket/all");
  loading.value = false;
});

async function save() {
  const response = await $fetch("/api/entry/edit", {
			method: "POST",
			body: {
				id: entry.value.id,
				timeBucketId: entry.value.time_bucket_id,
				startTime: entry.value.start_time,
				endTime: entry.value.end_time,
				description: entry.value.description,
			},
		});
  if (response.statusCode === 200) {
    navigateTo("/dashboard");
  }
}

async function cancel() {
  navigateTo("/dashboard");
}

</script>

<style>

</style>