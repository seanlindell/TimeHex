<template>
  <NuxtLink
    :to="`/entry/${props.entryBlock.id}`"
    class="grid grid-cols-[auto_3rem_minmax(0,1fr)_auto] items-center gap-3 py-2.5 -mx-2 px-2 rounded-md hover:bg-elevated transition-colors motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
    :aria-label="`${props.entryBlock.code} ${props.entryBlock.description}, ${props.entryBlock.start} to ${props.entryBlock.end}, ${props.entryBlock.duration}`"
  >
    <span class="w-2 self-stretch rounded-full" :style="{ backgroundColor: props.entryBlock.color }" aria-hidden="true" />
    <span class="display truncate text-base font-semibold" :style="{ color: props.entryBlock.color }" aria-hidden="true">{{ props.entryBlock.code }}</span>
    <span class="min-w-0" aria-hidden="true">
      <span class="block truncate text-sm font-medium text-highlighted">{{ props.entryBlock.description }}</span>
      <span class="flex flex-wrap items-center gap-x-2 text-xs text-muted">
        <span class="tabular-nums">{{ props.entryBlock.start }} – {{ props.entryBlock.end }}</span>
        <span v-for="tag in props.entryBlock.tags" :key="tag.id" class="inline-flex items-center gap-0.5 font-semibold" :style="{ color: tag.color }">
          <UIcon name="i-lucide-tag" class="size-3" aria-hidden="true" />{{ tag.code }}
        </span>
      </span>
    </span>
    <span class="text-sm tabular-nums text-highlighted" aria-hidden="true">{{ props.entryBlock.duration }}</span>
  </NuxtLink>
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
</script>
