<template>
  <NuxtLink :to="`/bucket/${props.bucketBlock.Id}`" :style="borderStyle" class="block max-w-full min-w-0 md:p-2 rounded-xl border-4 md:m-3 cursor-pointer hover:bg-elevated focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary" :aria-label="`Edit bucket ${props.bucketBlock.Code} ${props.bucketBlock.Name}`">
    <div class="flex items-center justify-between md:gap-3 min-w-0">
      <div class="flex flex-col gap-4 p-3 md:min-w-40 min-w-27 max-w-full min-w-0">
        <div class="md:text-5xl text-4xl font-bold text-center wrap-anywhere" :style="'color: ' + props.bucketBlock.Color">{{ props.bucketBlock.Code }}</div>
        <!-- A real space, so the text reads "CODE Name" like the aria-label (WCAG 2.5.3, axe label-content-name-mismatch). A flex column does not render it. -->
        {{ " " }}
        <div class="lg:text-2xl md:text-xl text-sm font-bold text-center wrap-anywhere">{{ props.bucketBlock.Name }}</div>
      </div>

    </div>
  </NuxtLink>
</template>

<script lang="ts" setup>
import type { Bucket } from "~~/shared/types/service/Bucket";

const props = defineProps<{
  bucketBlock: Bucket
}>();

const borderStyle = computed(() => ({
  borderColor: props.bucketBlock.Color,
}));

</script>
