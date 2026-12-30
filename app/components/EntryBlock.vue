<template>
	<!-- The row holds two controls side by side: the link to the entry's form and the Split button, which a link cannot contain. -->
	<div class="@container flex items-center gap-1">
		<NuxtLink
			:to="`/entry/${entryBlock.id}`"
			class="grid grid-cols-[3.75rem_minmax(0,1fr)_auto] @min-[19rem]:grid-cols-[5.25rem_minmax(0,1fr)_auto] @min-[36rem]:grid-cols-[5.75rem_minmax(0,1fr)_auto_4.5rem] items-center gap-x-3 @min-[36rem]:gap-x-4 flex-1 min-w-0 py-1.5 px-1.5 rounded-xl hover:bg-elevated transition-colors motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
		>
			<BucketCode :code="entryBlock.code" :color="entryBlock.color" size="row" class="row-span-2 @min-[36rem]:row-span-1 self-start @min-[36rem]:self-center" />{{ " " }}
			<div class="min-w-0 self-baseline @min-[36rem]:self-center">
				<div class="font-bold text-highlighted wrap-anywhere leading-snug">{{ entryBlock.description }}</div>{{ " " }}
				<div v-if="entryBlock.tags.length" class="flex flex-wrap items-center gap-1 mt-1">
					<TagChip v-for="tag in entryBlock.tags" :key="tag.id" :color="tag.color">{{ tag.code }}</TagChip>
				</div>
			</div>
			<div class="self-start @min-[36rem]:self-center col-span-2 col-start-2 row-start-2 @min-[36rem]:col-span-1 @min-[36rem]:col-start-3 @min-[36rem]:row-start-1 mt-0.5 @min-[36rem]:mt-0 text-xs @min-[36rem]:text-sm text-muted tabular-nums"><span class="whitespace-nowrap">{{ entryBlock.start }} to</span> <span class="whitespace-nowrap">{{ entryBlock.end }}</span></div>{{ " " }}
			<div class="display self-baseline @min-[36rem]:self-center col-start-3 row-start-1 @min-[36rem]:col-start-4 leading-snug @min-[36rem]:text-lg text-highlighted text-right tabular-nums whitespace-nowrap">{{ entryBlock.duration }}</div>
		</NuxtLink>
		<UButton
			size="lg"
			color="neutral"
			variant="ghost"
			icon="i-lucide-scissors"
			class="shrink-0 cursor-pointer text-muted hover:text-highlighted"
			:aria-label="splitLabel"
			@click="emit('split')"
		><span class="hidden @min-[44rem]:inline">Split</span></UButton>
	</div>
</template>

<script lang="ts" setup>
const props = defineProps<{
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
</script>
