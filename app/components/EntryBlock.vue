<template>
  <NuxtLink :to="`/entry/${props.entryBlock.id}`" :style="borderStyle" class="block p-2 rounded-xl border-4 my-3 mx-1 md:m-4 hover:bg-elevated cursor-pointer transition-colors duration-200 motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary" :aria-label="`Edit entry ${props.entryBlock.description || props.entryBlock.code}, ${props.entryBlock.start} to ${props.entryBlock.end}`">
    <!-- Mobile: colored code as a badge on the left, details stacked on the right with the times kept together on one line. md+: original single-row grid (md:contents dissolves the mobile wrapper so its children become grid cells). -->
    <div class="flex items-center gap-3 md:grid md:grid-cols-20 lg:grid-cols-22 md:gap-0">
      <div class="text-2xl md:text-5xl font-bold shrink-0 px-2 md:px-0 md:col-span-4" :style="'color: ' + props.entryBlock.color">{{ props.entryBlock.code }}</div>

      <div class="flex flex-col gap-1 flex-1 min-w-0 md:contents">
        <div class="flex flex-col gap-1 md:gap-2 min-w-0 md:col-span-5">
          <div class="text-lg md:text-2xl font-bold wrap-break-word">{{ props.entryBlock.description }}</div>
          <div class="text-lg md:text-3xl font-bold">{{ props.entryBlock.duration }}</div>
          <div v-if="props.entryBlock.tags.length" class="flex flex-wrap items-center gap-1">
            <span
              v-for="tag in props.entryBlock.tags"
              :key="tag.id"
              class="flex items-center gap-0.5 text-[10px] md:text-xs font-semibold leading-none px-1.5 py-0.5 rounded-full"
              :style="{ color: tag.color, backgroundColor: tag.color + '22' }"
            ><Icon name="i-heroicons:tag-solid" class="shrink-0" aria-hidden="true" />{{ tag.code }}</span>
          </div>
        </div>

        <div class="flex items-center gap-2 md:justify-between md:gap-5 md:col-span-11">
          <div class="text-lg md:text-xl lg:text-3xl font-bold">{{ props.entryBlock.start }}</div>
          <div class="flex items-center shrink-0"><Icon name="i-heroicons:arrow-right" :size="iconSize" aria-hidden="true" /></div>
          <div class="text-lg md:text-xl lg:text-3xl font-bold">{{ props.entryBlock.end }}</div>
        </div>
      </div>
    </div>
  </NuxtLink>
</template>

<script lang="ts" setup>
const { width } = useWindowSize();

const props = defineProps<
{ 
  entryBlock: {
    id: number,
    code: string,
    color: string,
    description: string,
    start: string,
    end: string,
    duration: string,
    tags: { id: number, code: string, color: string }[]
  }
}>();

const borderStyle = computed(() => ({
  borderColor: props.entryBlock.color,
}));

const iconSize = computed(() => (width.value > 768 ? 50 : 25));
</script>