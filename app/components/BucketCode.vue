<template>
	<!-- The outlined block that stands for a bucket, goal or tag everywhere: its code, in its colour, on a tint of it. -->
	<span
		class="code ink inline-flex items-center justify-center shrink-0 border-solid whitespace-nowrap overflow-hidden"
		:class="sizes[size]"
		:style="{ '--ink': color, borderColor: color, backgroundColor: `color-mix(in oklab, ${color} var(--th-tint), transparent)` }"
	><span class="truncate max-w-[5em]">{{ code }}</span></span>
</template>

<script setup lang="ts">
withDefaults(defineProps<{ code: string; color: string; size?: "sm" | "md" | "lg" }>(), { size: "md" });

const sizes = {
	sm: "text-xs h-6 min-w-12 px-1.5 border-2 rounded-md",
	md: "text-lg h-11 min-w-20 px-2.5 border-3 rounded-xl",
	lg: "text-3xl md:text-4xl h-16 md:h-20 min-w-28 px-4 border-4 rounded-2xl",
};
</script>
