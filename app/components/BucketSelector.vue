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
    <div ref="listContainerRef" class="flex flex-col max-h-110 overflow-y-auto mt-2 panel-raised divide-y divide-muted">
      <div 
        v-for="(bucket, index) in bucketSearchList"
        :key="bucket.Id"
        :ref="el => setBucketRef(el, index)"
        :tabindex="0"
        :class="{ 'bg-accented/60': focusedIndex === index }"
        class="focus-ring"
        @mouseover="focusedIndex = index"
        @keydown="handleBucketKeydown($event, bucket.Id)"
        @focus="focusedIndex = index"
      >
        <CompactBucketBlock 
          :bucket-block="bucket" 
          @click="selectBucket(bucket.Id)"
        />
      </div>
    </div>
  </div>
</template>

<script lang="ts" setup>
import type { Bucket } from "~~/shared/types/service/Bucket";

const props = defineProps<{
  buckets: Bucket[] | undefined,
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
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const searchInputRef = ref<any>(null);
const listContainerRef = ref<HTMLElement | null>(null);
const focusedIndex = ref(-1);
const bucketRefs = ref<(HTMLElement | null)[]>([]);

// eslint-disable-next-line @typescript-eslint/no-explicit-any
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

const selectBucket = (bucketId: number | undefined) => {
  emit('bucketSelected', bucketId);
};

const handleSearchKeydown = (event: KeyboardEvent) => {
  if (event.key === 'Enter' && bucketSearchList.value.length === 1) {
    event.preventDefault();
    selectBucket(bucketSearchList.value[0]!.Id);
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
[tabindex="0"] {
  transition: background-color 0.15s ease;
}
@media (prefers-reduced-motion: reduce) {
  [tabindex="0"] { transition: none; }
}
</style>