<template>
	<component :is="heading">
		<button
			type="button"
			class="flex w-full items-center justify-between gap-3 cursor-pointer select-none rounded-md text-left focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-primary"
			:aria-expanded="open"
			:aria-controls="controls"
			@click="open = !open"
		>
			<span class="display text-xl text-highlighted"><slot /></span>
			<Icon
				name="i-lucide-chevron-down"
				class="shrink-0 text-xl text-muted transition-transform duration-300 motion-reduce:transition-none"
				:class="open ? 'rotate-180' : 'rotate-0'"
				aria-hidden="true"
			/>
		</button>
	</component>
</template>

<script setup lang="ts">
// The clickable title above a UCollapsible: a real button inside the heading,
// so it is reachable by keyboard and reports whether its panel is open.
withDefaults(defineProps<{
	/** The heading level the title sits at in the page outline. */
	heading?: "h2" | "h3";
	/** The id of the panel the button controls, when the panel has one. */
	controls?: string;
}>(), { heading: "h2", controls: undefined });

const open = defineModel<boolean>("open", { required: true });
</script>
