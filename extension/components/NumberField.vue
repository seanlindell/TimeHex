<template>
	<div>
		<label class="label" :for="id">{{ label }}</label>
		<input
			:id="id"
			class="field w-24"
			type="number"
			inputmode="numeric"
			min="0"
			:max="max"
			step="1"
			:value="modelValue"
			@input="emit('update:modelValue', Number(($event.target as HTMLInputElement).value))"
		>
	</div>
</template>

<script setup lang="ts">
import { useId } from "vue";

defineProps<{ modelValue: number; label: string; max: number }>();
const emit = defineEmits<{ "update:modelValue": [value: number] }>();
const id = useId();
</script>
