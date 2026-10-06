<template>
	<button
		type="button"
		class="group relative flex flex-col justify-between text-left rounded-tile cursor-pointer tile-press active:tile-press-active disabled:cursor-wait disabled:opacity-70 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
		:class="size === 'small' ? 'p-3 min-h-20' : 'p-4 md:p-5 min-h-32 md:min-h-36'"
		:style="{ backgroundColor: bucket.Color, color: ink }"
		:disabled="disabled"
		@click="emit('select')"
	>
		<span class="font-semibold tracking-tight leading-none" :class="size === 'small' ? 'text-lg' : 'text-3xl md:text-4xl'">{{ bucket.Code }}</span>
		<span class="font-medium leading-snug truncate w-full" :class="size === 'small' ? 'text-xs mt-2 opacity-85' : 'text-sm md:text-base mt-3 opacity-90'">{{ bucket.Name }}</span>
	</button>
</template>

<script setup lang="ts">
import type { Bucket } from "~~/shared/types/service/Bucket";

/**
 * A bucket as a tile painted in its own colour. Tapping it is the action
 * (starting or switching the timer), so it is a button; its text is black or
 * white by contrast, computed from the paint.
 */
const props = withDefaults(defineProps<{
	bucket: Pick<Bucket, "Id" | "Code" | "Name" | "Color">;
	size?: "small" | "large";
	disabled?: boolean;
}>(), { size: "large", disabled: false });

const emit = defineEmits<{ select: [] }>();

const ink = computed(() => textColorOn(props.bucket.Color));
</script>
