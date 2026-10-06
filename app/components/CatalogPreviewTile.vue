<template>
	<div class="flex items-center gap-4" aria-hidden="true">
		<div class="flex h-24 w-36 shrink-0 flex-col justify-between rounded-tile p-3.5" :style="{ backgroundColor: paint, color: textColorOn(paint) }">
			<span class="text-2xl font-semibold tracking-tight leading-none truncate">{{ code || "CODE" }}</span>
			<span class="text-xs font-medium opacity-90 truncate">{{ name || "Name" }}</span>
		</div>
		<div class="flex flex-col gap-2">
			<span class="inline-flex items-center gap-2 rounded-full border border-default bg-elevated pl-1 pr-3 h-9 text-sm w-fit">
				<span class="flex h-7 min-w-7 items-center justify-center rounded-full px-2 text-[11px] font-semibold" :style="{ backgroundColor: paint, color: textColorOn(paint) }">{{ code || "CODE" }}</span>
				<span class="font-medium text-highlighted">{{ name || "Name" }}</span>
			</span>
			<span class="text-xs text-muted">How it will look as a tile and as a badge.</span>
		</div>
	</div>
</template>

<script setup lang="ts">
/**
 * A live preview of a bucket, goal or tag while its name, code and colour are
 * being edited: the tile the Home grid would paint, and the badge the lists
 * use. Decorative — the fields below carry the same values.
 */
const props = defineProps<{ name?: string; code?: string; color?: string }>();

const paint = computed(() => (isHexColor(props.color) ? props.color! : "#d9e5df"));
</script>
