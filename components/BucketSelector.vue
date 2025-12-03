<template>
  <div class="flex flex-col">
    <UInput autofocus v-model="searchInput" placeholder="Search Buckets" icon="i-heroicons:magnifying-glass" />
    <div class="flex flex-col max-h-120 overflow-y-auto py-4" >
      <div v-for="bucket in bucketSearchList" :key="bucket.id">
        <CompactBucketBlock :bucketBlock="bucket" @click="$emit('bucketSelected', bucket.id)" />
      </div>
    </div>
  </div>
</template>

<script lang="ts" setup>
const { data: buckets, refresh } = useFetch("/api/bucket/all");

defineEmits(['bucketSelected']);

const bucketSearchList = computed(() => {
	if (buckets.value == null) return [];
	return buckets.value.filter((bucket) => {
		return bucket.name.toLowerCase().includes(searchInput.value.toLowerCase())
      || bucket.code.toLowerCase().includes(searchInput.value.toLowerCase());
	});
});

const searchInput = ref("");

</script>

<style>

</style>