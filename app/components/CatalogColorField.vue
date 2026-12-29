<template>
	<div class="flex flex-col gap-3">
		<UColorPicker :model-value="pickerColor" @update:model-value="onPickerUpdate" />
		<div class="flex flex-wrap items-center gap-2">
			<span
				class="swatch size-7 shrink-0 rounded-md border border-default"
				:style="{ backgroundColor: previewColor }"
				aria-hidden="true"
			/>
			<UInput
				v-model="color"
				aria-label="Color (hex)"
				placeholder="#4f46e5"
				maxlength="9"
				autocomplete="off"
				spellcheck="false"
				class="w-27 @min-[22rem]:w-32 font-mono"
			/>
			<UButton
				type="button"
				size="sm"
				variant="soft"
				color="neutral"
				class="cursor-pointer"
				@click="setRandomColor"
			>
				Random Color
			</UButton>
		</div>
		<div role="group" aria-label="Color presets" class="flex flex-wrap gap-1 @min-[24rem]:gap-1.5">
			<button
				v-for="preset in PRESET_COLORS"
				:key="preset.hex"
				type="button"
				class="swatch size-7 rounded-md border border-default cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
				:class="isSelected(preset.hex) ? 'ring-2 ring-primary ring-offset-2 ring-offset-default' : ''"
				:style="{ backgroundColor: preset.hex }"
				:aria-label="`Choose ${preset.name} (${preset.hex})`"
				:aria-pressed="isSelected(preset.hex)"
				@click="color = preset.hex"
			/>
		</div>
	</div>
</template>

<script setup lang="ts">
import { isHexColor, normalizeHexColor, randomHexColor } from "~~/shared/utils/color";

/**
 * Keyboard-accessible color selector for buckets, tags and goals (MOB-2).
 *
 * Nuxt UI's `UColorPicker` relies on pointer dragging and exposes no focusable
 * keyboard controls. Pairing it with a hex text input and named swatch buttons
 * lets keyboard and screen-reader users choose any color directly while
 * `catalogValidation` validates the hex value on submit.
 */
const color = defineModel<string | undefined>({ required: true });

const DEFAULT_PICKER_COLOR = "#4f46e5";

const PRESET_COLORS = [
	{ name: "Red", hex: "#dc2626" },
	{ name: "Orange", hex: "#ea580c" },
	{ name: "Amber", hex: "#d97706" },
	{ name: "Emerald", hex: "#10b981" },
	{ name: "Teal", hex: "#0d9488" },
	{ name: "Sky", hex: "#0284c7" },
	{ name: "Blue", hex: "#2563eb" },
	{ name: "Indigo", hex: "#4f46e5" },
	{ name: "Purple", hex: "#9333ea" },
	{ name: "Pink", hex: "#db2777" },
] as const;

// Keep UColorPicker on the last valid six-digit hex while the user is mid-edit
// in the text input, so typing an incomplete string never breaks the picker.
const lastValidPickerColor = ref(normalizeHexColor(color.value) ?? DEFAULT_PICKER_COLOR);
watch(color, (value) => {
	const normalized = normalizeHexColor(value);
	if (normalized != null) lastValidPickerColor.value = normalized;
});

const pickerColor = computed(() => normalizeHexColor(color.value) ?? lastValidPickerColor.value);
const previewColor = computed(() => {
	const value = color.value?.trim();
	return value != null && isHexColor(value) ? value : "transparent";
});

function onPickerUpdate(value: string | undefined) {
	if (value == null) return;
	// UColorPicker re-emits after converting through HSV (often uppercased);
	// leave the user's text input alone when it already names the same color.
	if (normalizeHexColor(value) === normalizeHexColor(color.value)) return;
	color.value = value.toLowerCase();
}

function setRandomColor() {
	color.value = randomHexColor();
}

function isSelected(hex: string): boolean {
	return normalizeHexColor(color.value) === hex;
}
</script>
