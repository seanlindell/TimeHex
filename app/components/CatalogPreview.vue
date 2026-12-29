<template>
	<div
		aria-hidden="true"
		class="edge flex flex-wrap items-center gap-x-4 gap-y-2 rounded-2xl border-4 border-solid ring ring-default px-4 py-3"
		:style="{ '--ink': shown, backgroundColor: `color-mix(in oklab, ${shown} var(--th-tint), var(--ui-bg))` }"
	>
		<span class="code ink text-2xl @min-[36rem]:text-3xl wrap-anywhere">{{ code?.trim() || "CODE" }}</span>
		<span class="font-semibold text-highlighted wrap-anywhere">{{ name?.trim() || "Name" }}</span>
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
