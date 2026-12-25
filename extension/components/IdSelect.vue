<template>
	<div>
		<label class="label" :for="id">{{ label }}</label>
		<select :id="id" class="field" :value="modelValue" @change="emit('update:modelValue', Number(($event.target as HTMLSelectElement).value))">
			<option v-if="!items.some((item) => item.Id === modelValue)" :value="modelValue" disabled>
				{{ modelValue > 0 ? `#${modelValue} (not in this account)` : `Choose…` }}
			</option>
			<option v-for="item in items" :key="item.Id" :value="item.Id">{{ item.Code }} · {{ item.Name }}</option>
		</select>
	</div>
</template>

<script setup lang="ts">
import { useId } from "vue";

defineProps<{ modelValue: number; items: { Id: number; Name: string; Code: string }[]; label: string }>();
const emit = defineEmits<{ "update:modelValue": [value: number] }>();
const id = useId();
</script>
