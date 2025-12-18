<template>
  <div class="flex flex-col">
    <UInput 
      ref="searchInputRef"
      autofocus 
      v-model="searchInput" 
      placeholder="Search Buckets" 
      icon="i-heroicons:magnifying-glass"
      @keydown="handleSearchKeydown"
    />
    <div class="flex flex-col max-h-120 overflow-y-auto py-4" ref="listContainerRef">
      <div 
        v-for="(bucket, index) in bucketSearchList" 
        :key="bucket.id"
        :ref="el => setBucketRef(el, index)"
        :tabindex="0"
        :class="{ 'bg-gray-800 rounded-xl  m-1': focusedIndex === index }"
        @mouseover="focusedIndex = index"
        @keydown="handleBucketKeydown($event, bucket.id)"
        @focus="focusedIndex = index"
      >
        <CompactBucketBlock 
          :bucketBlock="bucket" 
          @click="selectBucket(bucket.id)" 
        />
      </div>
    </div>
  </div>
</template>

<script lang="ts" setup>
const props = defineProps<{
  buckets: {
      id: number;
      name: string;
      user_id: number;
      code: string;
      color: string;
    }[] | null,
}>();

const emit = defineEmits(['bucketSelected']);

const bucketSearchList = computed(() => {
	if (props.buckets == null) return [];
	return props.buckets.filter((bucket) => {
		return bucket.name.toLowerCase().includes(searchInput.value.toLowerCase())
      || bucket.code.toLowerCase().includes(searchInput.value.toLowerCase());
	});
});

const searchInput = ref("");
const searchInputRef = ref<any>(null);
const listContainerRef = ref<HTMLElement | null>(null);
const focusedIndex = ref(-1);
const bucketRefs = ref<(HTMLElement | null)[]>([]);

const setBucketRef = (el: any, index: number) => {
  if (el) {
    bucketRefs.value[index] = el;
  }
};

// Clear bucket refs when list changes
watch(bucketSearchList, () => {
  bucketRefs.value = [];
  focusedIndex.value = -1;
});

const selectBucket = (bucketId: number) => {
  emit('bucketSelected', bucketId);
};

const handleSearchKeydown = (event: KeyboardEvent) => {
  if (event.key === 'Enter' && bucketSearchList.value.length === 1) {
    event.preventDefault();
    selectBucket(bucketSearchList.value[0].id);
    return;
  }
  if (event.key === 'ArrowDown' || event.key === 'Tab' && !event.shiftKey) {
    event.preventDefault();
    if (bucketSearchList.value.length > 0) {
      focusedIndex.value = 0;
      nextTick(() => {
        bucketRefs.value[0]?.focus();
      });
    }
  }
};

const handleBucketKeydown = (event: KeyboardEvent, bucketId: number) => {
  const currentIndex = focusedIndex.value;
  const maxIndex = bucketSearchList.value.length - 1;

  switch (event.key) {
    case 'ArrowDown':
    case 'Tab':
      if (event.shiftKey && event.key === 'Tab') {
        // Shift+Tab - go up
        event.preventDefault();
        if (currentIndex > 0) {
          focusedIndex.value = currentIndex - 1;
          nextTick(() => {
            bucketRefs.value[currentIndex - 1]?.focus();
          });
        } else {
          // Go back to search input
          focusedIndex.value = -1;
          searchInputRef.value?.$el?.querySelector('input')?.focus();
        }
      } else {
        // Tab or ArrowDown - go down
        event.preventDefault();
        if (currentIndex < maxIndex) {
          focusedIndex.value = currentIndex + 1;
          nextTick(() => {
            bucketRefs.value[currentIndex + 1]?.focus();
          });
        }
      }
      break;

    case 'ArrowUp':
      event.preventDefault();
      if (currentIndex > 0) {
        focusedIndex.value = currentIndex - 1;
        nextTick(() => {
          bucketRefs.value[currentIndex - 1]?.focus();
        });
      } else {
        // Go back to search input
        focusedIndex.value = -1;
        searchInputRef.value?.$el?.querySelector('input')?.focus();
      }
      break;
    case 'Enter':
      event.preventDefault();
      selectBucket(bucketId);
      break;
  }
};
</script>

<style>
/* Optional: Add smooth focus transitions */
[tabindex="0"] {
  transition: all 0.15s ease;
}
</style>