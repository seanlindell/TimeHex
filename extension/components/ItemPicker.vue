<template>
	<div class="flex flex-col gap-2">
		<label class="sr-only" :for="inputId">{{ label }}</label>
		<input :id="inputId" ref="input" v-model="query" class="field" type="search" :placeholder="label" autocomplete="off" @keydown.enter.prevent="pickFirst" >
		<ul class="flex max-h-56 flex-col overflow-y-auto" role="list">
			<li v-for="item in filtered" :key="item.Id">
				<button
					type="button"
					class="flex w-full cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-neutral-100 dark:hover:bg-neutral-800"
					:aria-label="`${actionLabel} ${item.Code} ${item.Name}`"
					@click="emit('pick', item.Id)"
				>
					<ColorDot :color="item.Color" />
					<span class="w-12 shrink-0 font-mono text-xs">{{ item.Code }}</span>
					<span class="min-w-0 flex-1 truncate">{{ item.Name }}</span>
					<span v-if="item.Note" class="muted text-xs">{{ item.Note }}</span>
				</button>
			</li>
			<li v-if="filtered.length === 0" class="muted px-2 py-1.5 text-sm">Nothing matches.</li>
		</ul>
	</div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref, useId } from "vue";
import ColorDot from "./ColorDot.vue";

export type PickerItem = { Id: number; Name: string; Code: string; Color: string; Note?: string };

const props = defineProps<{ items: PickerItem[]; label: string; actionLabel: string }>();
const emit = defineEmits<{ pick: [id: number] }>();

const inputId = useId();
const input = ref<HTMLInputElement | null>(null);
const query = ref("");

const filtered = computed(() => {
	const text = query.value.trim().toLowerCase();
	if (text.length === 0) return props.items;
	return props.items.filter((item) => item.Name.toLowerCase().includes(text) || item.Code.toLowerCase().includes(text));
});

function pickFirst() {
	const first = filtered.value[0];
	if (first) emit("pick", first.Id);
}

onMounted(() => input.value?.focus());
</script>
