<template>
	<span class="readout inline-flex items-center gap-1 text-[11px] font-medium leading-none px-1.5 py-[3px] rounded-sm border border-default bg-default/40 text-toned">
		<span class="size-1.5 rounded-full shrink-0" :style="{ backgroundColor: color }" aria-hidden="true" />{{ code }}
	</span>
</template>

<script setup lang="ts">
/**
 * A tag on a readout: its code in the default text colour, with the tag's own
 * colour carried by a dot. Painting the code itself in a user-chosen colour
 * left dark tags unreadable on the dark panel.
 */
defineProps<{
	code: string;
	color: string;
}>();
</script>
