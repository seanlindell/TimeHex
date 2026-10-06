<template>
	<component
		:is="toggle ? 'button' : 'span'"
		:type="toggle ? 'button' : undefined"
		:aria-pressed="toggle ? selected : undefined"
		class="inline-flex items-center gap-1 rounded-full border px-2.5 h-7 text-xs font-semibold leading-none whitespace-nowrap"
		:class="[
			toggle ? 'cursor-pointer transition-colors motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary' : '',
			size === 'sm' ? 'h-6 px-2 text-[11px]' : '',
		]"
		:style="style"
		@click="toggle ? emit('toggle') : undefined"
	>
		<UIcon name="i-lucide-tag" class="size-3 shrink-0" aria-hidden="true" />
		{{ tag.Code }}
	</component>
</template>

<script setup lang="ts">
import type { Tag } from "~~/shared/types/service/Tag";

/**
 * A tag as a pill. Selected (or static) chips are filled with the tag's own
 * colour and lettered black or white by contrast; an unselected toggle shows
 * the colour as its outline and a dot-free label in default ink.
 */
const props = withDefaults(defineProps<{
	tag: Pick<Tag, "Id" | "Code" | "Color">;
	/** Renders a pressable chip that reports `toggle`. */
	toggle?: boolean;
	selected?: boolean;
	size?: "sm" | "md";
}>(), { toggle: false, selected: true, size: "md" });

const emit = defineEmits<{ toggle: [] }>();

const style = computed(() => {
	if (props.toggle && !props.selected) {
		return { borderColor: props.tag.Color, color: "var(--ui-text)", backgroundColor: "transparent" };
	}
	return { borderColor: props.tag.Color, backgroundColor: props.tag.Color, color: textColorOn(props.tag.Color) };
});
</script>
