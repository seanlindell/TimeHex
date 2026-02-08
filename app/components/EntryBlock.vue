<template>
  <div :style="borderStyle" class="p-2 rounded-xl border-4 m-4 hover:bg-elevated cursor-pointer transition-colors duration-200" @click="editEntry(props.entryBlock.id)">
    <div class="grid grid-cols-20 lg:grid-cols-22 items-center">
      <div class="md:text-5xl text-2xl font-bold col-span-4" :style="'color: ' + props.entryBlock.color">{{ props.entryBlock.code }}</div>
      <div class="flex flex-col md:gap-2 col-span-5">
        <div class="lg:text-2xl md:text-2xl text-lg font-bold">{{ props.entryBlock.description }}</div>
        <div class="md:text-3xl text-lg font-bold">{{ props.entryBlock.duration }}</div>
      </div>

      <div class="flex justify-between md:gap-5 items-center col-span-11 flex-row">
        <div class="lg:text-3xl md:text-xl text-lg font-bold">{{ props.entryBlock.start }}</div>
        <div class="flex items-center"> <Icon name="i-heroicons:arrow-right" :size="iconSize" /></div>
        <div class="lg:text-3xl md:text-xl text-lg font-bold">{{ props.entryBlock.end }}</div>
      </div>
    </div>
  </div>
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
    duration: string
  }
}>();

function editEntry(entryId: number | undefined) {
  if (!entryId) return;
	navigateTo(`/entry/${entryId}`);
}

const borderStyle = computed(() => ({
  borderColor: props.entryBlock.color,
}));

const iconSize = computed(() => (width.value > 768 ? 50 : 25));
</script>