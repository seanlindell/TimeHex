<template>
	<!-- The row holds two controls side by side: the link to the entry's form and the Split button, which a link cannot contain. -->
	<div class="group flex items-center gap-1 rounded-2xl hover:bg-elevated transition-colors motion-reduce:transition-none">
		<NuxtLink
			:to="`/entry/${entryBlock.id}`"
			class="grid grid-cols-[5.25rem_minmax(0,1fr)] sm:grid-cols-[5.75rem_minmax(0,1fr)_auto] items-center gap-x-3 sm:gap-x-4 gap-y-0.5 flex-1 min-w-0 p-2 rounded-2xl cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
		>
			<BucketCode :code="entryBlock.code" :color="entryBlock.color" class="w-full max-sm:text-base max-sm:px-1 row-span-2 sm:row-span-1" />{{ " " }}
			<div class="min-w-0">
				<div class="font-semibold text-highlighted wrap-anywhere leading-snug">{{ entryBlock.description }}</div>{{ " " }}
				<div v-if="entryBlock.tags.length" class="flex flex-wrap items-center gap-1 mt-1">
					<span
						v-for="tag in entryBlock.tags"
						:key="tag.id"
						class="flex items-center gap-1 text-xs font-semibold leading-none px-1.5 py-1 rounded-md"
						:style="{ color: tag.color, backgroundColor: `color-mix(in oklab, ${tag.color} 13%, transparent)` }"
					><Icon name="i-lucide-tag" class="shrink-0" aria-hidden="true" />{{ tag.code }}</span>
				</div>
			</div>
			<div class="col-start-2 sm:col-start-3 flex sm:flex-col items-baseline sm:items-end gap-x-3 tabular-nums">
				<div class="display text-base sm:text-lg text-highlighted whitespace-nowrap order-2 sm:order-1 ml-auto sm:ml-0">{{ entryBlock.duration }}</div>{{ " " }}
				<div class="text-xs sm:text-sm text-muted whitespace-nowrap order-1 sm:order-2">{{ entryBlock.start }} to {{ entryBlock.end }}</div>
			</div>
		</NuxtLink>
		<UButton
			size="lg"
			color="neutral"
			variant="ghost"
			icon="i-lucide-scissors"
			class="shrink-0 cursor-pointer text-muted hover:text-highlighted"
			:aria-label="splitLabel"
			@click="emit('split')"
		/>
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
