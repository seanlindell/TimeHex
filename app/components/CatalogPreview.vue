<template>
	<!-- The block being made, as every list and report will show it. Decorative: the fields beside it say the same. -->
	<div aria-hidden="true">
		<p class="text-sm font-medium mb-2">Preview</p>
		<div class="flex flex-col justify-between gap-6 min-h-36 p-4 rounded-2xl border-4 border-solid edge" :style="{ '--ink': shown, backgroundColor: `color-mix(in oklab, ${shown} var(--th-tint), var(--ui-bg))` }">
			<div class="code ink text-4xl wrap-anywhere" :style="{ '--ink': shown }">{{ code?.trim() || "CODE" }}</div>
			<div class="font-semibold text-highlighted text-lg leading-tight wrap-anywhere">{{ name?.trim() || "Name" }}</div>
		</div>
	</div>
</template>

<script setup lang="ts">
const props = defineProps<{ code: string | undefined; name: string | undefined; color: string | undefined }>();

// Keeps the last usable colour while a hex value is being typed.
const shown = ref(normalizeHexColor(props.color) ?? "#4f46e5");
watch(() => props.color, (value) => {
	const normalized = normalizeHexColor(value);
	if (normalized != null) shown.value = normalized;
});
</script>
