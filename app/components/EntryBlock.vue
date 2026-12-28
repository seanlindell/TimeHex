<template>
  <!-- The card holds two controls side by side: the link to the entry's form and the Split button, which a link cannot contain. -->
  <div :style="borderStyle" class="flex items-center rounded-xl border-4 my-3 mx-1 md:m-4">
    <NuxtLink :to="`/entry/${props.entryBlock.id}`" class="block flex-1 min-w-0 p-2 rounded-lg hover:bg-elevated cursor-pointer transition-colors duration-200 motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary">
      <!-- Below lg (the sidebar leaves too little room at md): colored code as a badge on the left, details stacked on the right with the times on one line where they fit (in the dashboard widget on a phone they wrap, clear of the Split button). lg+: a single-row grid (lg:contents dissolves the wrapper so its children become grid cells). The code's column never gets narrower than the code, which would run into the description; a code saved before the 3-4 character rule is cut short at 5em. -->
      <div class="flex items-center gap-3 lg:grid lg:grid-cols-[minmax(max-content,4fr)_minmax(0,5fr)_minmax(0,11fr)] lg:gap-4">
        <div class="text-2xl lg:text-5xl font-bold shrink-0 truncate max-w-[5em] px-2 lg:px-0" :style="'color: ' + props.entryBlock.color">{{ props.entryBlock.code }}</div>

        <div class="flex flex-col gap-1 flex-1 min-w-0 lg:contents">
          <div class="flex flex-col gap-1 lg:gap-2 min-w-0">
            <div class="text-lg md:text-2xl font-bold wrap-anywhere">{{ props.entryBlock.description }}</div>
            <div class="text-lg md:text-2xl xl:text-3xl font-bold">{{ props.entryBlock.duration }}</div>
            <div v-if="props.entryBlock.tags.length" class="flex flex-wrap items-center gap-1">
              <span
                v-for="tag in props.entryBlock.tags"
                :key="tag.id"
                class="flex items-center gap-0.5 text-[10px] md:text-xs font-semibold leading-none px-1.5 py-0.5 rounded-full"
                :style="{ color: tag.color, backgroundColor: tag.color + '22' }"
              ><Icon name="i-lucide-tag" class="shrink-0" aria-hidden="true" />{{ tag.code }}</span>
            </div>
          </div>

          <div class="flex flex-wrap items-center gap-x-2 lg:flex-nowrap lg:justify-between xl:gap-x-5">
            <div class="text-lg md:text-xl xl:text-3xl font-bold">{{ props.entryBlock.start }}</div>
            <div class="flex items-center shrink-0"><Icon name="i-lucide-arrow-right" class="text-[25px] xl:text-[50px]" aria-hidden="true" /></div>
            <div class="text-lg md:text-xl xl:text-3xl font-bold">{{ props.entryBlock.end }}</div>
          </div>
        </div>
      </div>
    </NuxtLink>
    <UButton
      size="xl"
      color="neutral"
      variant="ghost"
      icon="i-lucide-scissors"
      class="shrink-0 cursor-pointer mx-0.5 md:mx-2"
      :aria-label="splitLabel"
      @click="emit('split')"
    ><span class="hidden md:inline">Split</span></UButton>
  </div>
</template>

<script lang="ts" setup>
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

const emit = defineEmits<{ split: [] }>();

// Names the entry, since every row has the same button.
const splitLabel = computed(() => `Split entry ${props.entryBlock.code} ${props.entryBlock.description}, ${props.entryBlock.start}`);

const borderStyle = computed(() => ({
  borderColor: props.entryBlock.color,
}));
</script>