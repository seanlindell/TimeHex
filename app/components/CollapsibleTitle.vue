<template>
	<component :is="heading" class="flex min-w-0">
		<button
			type="button"
			class="flex items-center gap-2 min-w-0 cursor-pointer select-none rounded-sm font-semibold text-highlighted focus-ring"
			:class="size === 'md' ? 'text-base' : 'text-sm'"
			:aria-expanded="open"
			:aria-controls="controls"
			@click="open = !open"
		>
			<span class="size-1.5 rounded-full shrink-0" :class="open ? 'bg-primary' : 'bg-accented'" aria-hidden="true" />
			<span class="truncate"><slot /></span>
			<UIcon
				name="i-lucide-chevron-down"
				class="size-4 shrink-0 text-muted transition-transform duration-200 motion-reduce:transition-none"
				:class="open ? 'rotate-180' : 'rotate-0'"
				aria-hidden="true"
			/>
		</button>
	</component>
</template>

<script setup lang="ts">
// The clickable title above a UCollapsible: a real button inside the heading,
// so it is reachable by keyboard and reports whether its panel is open. The
// small dot is the instrument's status light — lit while the panel is open.
withDefaults(defineProps<{
	/** The heading level the title sits at in the page outline. */
	heading?: "h2" | "h3";
	/** The id of the panel the button controls, when the panel has one. */
	controls?: string;
	/** `md` for a page section, `sm` (the default) for a card title. */
	size?: "sm" | "md";
}>(), { heading: "h2", controls: undefined, size: "sm" });

const open = defineModel<boolean>("open", { required: true });
</script>
