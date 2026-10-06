<template>
	<component :is="heading" class="flex" :class="align === 'start' ? 'justify-start' : 'justify-center'">
		<button
			type="button"
			class="flex items-center gap-2 cursor-pointer select-none rounded-full text-lg font-semibold text-highlighted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
			:aria-expanded="open"
			:aria-controls="controls"
			@click="open = !open"
		>
			<slot />
			<UIcon
				name="i-lucide-chevron-down"
				class="size-5 shrink-0 text-muted transition-transform duration-300 motion-reduce:transition-none"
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
	/** Where the title sits: centred (the default) or at the start of the line. */
	align?: "start" | "center";
}>(), { heading: "h2", controls: undefined, align: "center" });

const open = defineModel<boolean>("open", { required: true });
</script>
