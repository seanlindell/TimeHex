<template>
  <div class="flex flex-col">
    <UInput 
      ref="searchInputRef"
      v-model="searchInput" 
      autofocus 
      aria-label="Search buckets"
      size="xl"
      placeholder="Search Buckets" 
      icon="i-lucide-search"
      @keydown="handleSearchKeydown"
    />
    <div ref="listContainerRef" class="flex flex-col max-h-110 overflow-y-auto py-4">
      <button 
        v-for="(bucket, index) in bucketSearchList"
        :key="bucket.Id"
        :ref="el => setBucketRef(el, index)"
        type="button"
        class="text-left rounded-xl focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary"
        :class="{ 'bg-elevated': focusedIndex === index }"
        @click="selectBucket(bucket.Id)"
        @mouseover="focusedIndex = index"
        @keydown="handleBucketKeydown($event, bucket.Id)"
        @focus="focusedIndex = index"
      >
        <CompactBucketBlock 
          :bucket-block="bucket" 
        />
      </button>
      <div v-if="buckets?.length === 0" class="py-4 text-center">
        <p class="font-bold text-highlighted">No buckets yet</p>
        <p class="mt-1 text-sm text-muted">A bucket is a kind of time, like work or sleep.</p>
        <UButton to="/bucket" icon="i-lucide-plus" class="mt-4" @click="emit('leave')">Create bucket</UButton>
      </div>
      <p v-else-if="buckets?.length && bucketSearchList.length === 0" class="py-4 text-center text-muted">No bucket matches “{{ searchInput }}”.</p>
    </div>
  </div>
</template>

<script lang="ts" setup>
import type { ComponentPublicInstance } from "vue";
import type { Bucket } from "~~/shared/types/service/Bucket";

const props = defineProps<{
  buckets: Bucket[] | undefined,
}>();

const emit = defineEmits(['bucketSelected', 'leave']);

const bucketSearchList = computed(() => {
	if (props.buckets == null) return [];
	return props.buckets.filter((bucket) => {
		return bucket.Name.toLowerCase().includes(searchInput.value.toLowerCase())
      || bucket.Code.toLowerCase().includes(searchInput.value.toLowerCase());
	});
});

const searchInput = ref("");
const searchInputRef = ref<ComponentPublicInstance | null>(null);
const listContainerRef = ref<HTMLElement | null>(null);
const focusedIndex = ref(-1);
const bucketRefs = ref<(HTMLElement | null)[]>([]);

const setBucketRef = (el: Element | ComponentPublicInstance | null, index: number) => {
  if (el instanceof HTMLElement) {
    bucketRefs.value[index] = el;
  }
};

// Clear bucket refs when list changes
watch(bucketSearchList, () => {
  bucketRefs.value = [];
  focusedIndex.value = -1;
});

const selectBucket = (bucketId: number | undefined) => {
  emit('bucketSelected', bucketId);
};

const handleSearchKeydown = (event: KeyboardEvent) => {
  if (event.key === 'Enter' && bucketSearchList.value.length === 1) {
    event.preventDefault();
    selectBucket(bucketSearchList.value[0]!.Id);
    return;
  }
  if (event.key === 'ArrowDown' || (event.key === 'Tab' && !event.shiftKey)) {
    if (bucketSearchList.value.length > 0) {
      event.preventDefault();
      focusedIndex.value = 0;
      nextTick(() => {
        bucketRefs.value[0]?.focus();
      });
    }
  }
};

const handleBucketKeydown = (event: KeyboardEvent, bucketId: number | undefined) => {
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
        if (currentIndex < maxIndex) {
          event.preventDefault();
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
    case ' ':
    case 'Enter':
      event.preventDefault();
      selectBucket(bucketId);
      break;
  }
};
</script>