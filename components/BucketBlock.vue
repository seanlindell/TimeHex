<template>
  <div :style="borderStyle" class="p-2 rounded-xl border-4 m-4">
    <div class="flex items-center justify-between gap-3">
      <div class="flex flex-col gap-4">
        <div class="md:text-5xl text-2xl font-bold" :style="'color: ' + props.bucketBlock.color">{{ props.bucketBlock.code }}</div>
        <div class="lg:text-2xl md:text-xl text-sm font-bold">{{ props.bucketBlock.name }}</div>
      </div>
      
      <div class="flex gap-4 justify-end items-center">
        <Icon class="cursor-pointer" name="i-heroicons:pencil-square" :size="iconSize" @click="editBucket(props.bucketBlock.id)" />
        <!-- <Icon name="i-heroicons:trash" :size="iconSize" /> -->
      </div>

    </div>
  </div>
</template>

<script setup>
const props = defineProps({
  bucketBlock: {
    default: {
      id: 0,
      name: "",
      code: "",
      color: "#000000",
    },
  }
});

function editBucket(bucketId) {
	navigateTo(`/bucket/${bucketId}`);
}

async function startTimer() {
	const response = await $fetch("/api/flow/new", {
		method: "POST",
		body: {
			timeBucketId: props.bucketBlock.id,
		},
	});

	await refreshNuxtData();
}

const borderStyle = computed(() => ({
  borderColor: props.bucketBlock.color,
}));

const iconSize = computed(() => (window !== undefined && window.innerWidth > 768 ? 50 : 25));
</script>