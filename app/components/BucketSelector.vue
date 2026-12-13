<template>
  <div class="flex flex-col">
    <UInput 
      ref="searchInputRef"
      v-model="searchInput" 
      autofocus 
      placeholder="Search Buckets" 
      icon="i-lucide-search"
      @keydown="handleSearchKeydown"
    />
    <p v-if="loading" role="status" class="py-4 text-muted">Loading bucket suggestions…</p>
    <div v-else ref="listContainerRef" class="flex flex-col max-h-110 overflow-y-auto py-4">
      <button 
        v-for="(bucket, index) in bucketSearchList"
        :key="bucket.Id"
        :ref="el => setBucketRef(el, index)"
        type="button"
        class="text-left focus-visible:outline-2 focus-visible:outline-primary motion-reduce:transition-none"
        :class="{ 'bg-elevated rounded-xl  m-1': focusedIndex === index }"
        @click="selectBucket(bucket.Id)"
        @mouseover="focusedIndex = index"
        @keydown="handleBucketKeydown($event, bucket.Id)"
        @focus="focusedIndex = index"
      >
        <CompactBucketBlock 
          :bucket-block="bucket" 

        />
        <span v-if="annotations?.[bucket.Id]" class="block px-3 pb-2 text-sm text-muted">{{ annotations[bucket.Id] }}</span>
      </button>
    </div>
  </div>
</template>

<script lang="ts" setup>
import type { ComponentPublicInstance } from "vue";
import type { Bucket } from "~~/shared/types/service/Bucket";

const props = defineProps<{
  buckets: Bucket[] | undefined,
  annotations?: Record<number, string>,
  /**
   * While true, the search box is there (and focused) but the buckets are
   * not shown, so nothing can be clicked in an order about to change. Enter
   * on a single match still picks it: that does not depend on the order.
   */
  loading?: boolean,
}>();

const emit = defineEmits(['bucketSelected']);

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
  if (props.loading) return;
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

<style>
/* Optional: Add smooth focus transitions */
[tabindex="0"] {
  transition: all 0.15s ease;
}
</style>