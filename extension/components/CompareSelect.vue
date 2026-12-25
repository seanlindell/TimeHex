<template>
	<div>
		<label class="label" :for="id">{{ label }}</label>
		<select :id="id" class="field w-auto" :value="modelValue" @change="emit('update:modelValue', ($event.target as HTMLSelectElement).value as Comparison)">
			<option value="atLeast">at least</option>
			<option value="under">under</option>
		</select>
	</div>
</template>

<script setup lang="ts">
import { useId } from "vue";
import type { Comparison } from "../../shared/triggers/definition";

defineProps<{ modelValue: Comparison; label: string }>();
const emit = defineEmits<{ "update:modelValue": [value: Comparison] }>();
const id = useId();
</script>
