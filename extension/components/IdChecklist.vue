<template>
	<fieldset>
		<legend class="label">{{ legend }}</legend>
		<p v-if="items.length === 0" class="muted text-sm">{{ empty }}</p>
		<div v-else class="flex max-h-40 flex-col gap-1 overflow-y-auto rounded-md border border-neutral-300 p-2 dark:border-neutral-600">
			<label v-for="item in items" :key="item.Id" class="flex cursor-pointer items-center gap-2 text-sm">
				<input type="checkbox" :checked="modelValue.includes(item.Id)" @change="toggle(item.Id, ($event.target as HTMLInputElement).checked)" >
				<ColorDot :color="item.Color" />
				<span class="font-mono text-xs">{{ item.Code }}</span>
				<span class="truncate">{{ item.Name }}</span>
			</label>
		</div>
	</fieldset>
</template>

<script setup lang="ts">
import ColorDot from "./ColorDot.vue";

const props = defineProps<{ modelValue: number[]; items: { Id: number; Name: string; Code: string; Color: string }[]; legend: string; empty: string }>();
const emit = defineEmits<{ "update:modelValue": [value: number[]] }>();

function toggle(id: number, checked: boolean) {
	const rest = props.modelValue.filter((value) => value !== id);
	emit("update:modelValue", checked ? [...rest, id] : rest);
}
</script>
