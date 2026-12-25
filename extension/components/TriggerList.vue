<template>
	<section class="flex flex-col gap-2" :aria-labelledby="headingId">
		<h3 :id="headingId" class="font-semibold">{{ title }}</h3>
		<p class="muted text-sm">{{ description }}</p>
		<p v-if="items.length === 0" class="muted text-sm italic">{{ empty }}</p>
		<ul class="flex flex-col gap-2">
			<li v-for="(item, index) in items" :key="item.id" class="card flex items-start gap-3">
				<label class="mt-1 flex cursor-pointer items-center" :title="item.enabled ? 'On' : 'Off'">
					<input type="checkbox" :checked="item.enabled" :aria-label="`${item.name} on`" :disabled="busy" @change="emit('toggle', item, ($event.target as HTMLInputElement).checked)" >
				</label>
				<div class="min-w-0 flex-1">
					<p class="font-medium" :class="{ 'muted line-through': !item.enabled || item.pausedHere }">{{ item.name }}</p>
					<p class="muted text-sm">{{ describe(item) }}</p>
					<label v-if="item.scope === 'synced'" class="mt-1 flex cursor-pointer items-center gap-2 text-xs">
						<input type="checkbox" :checked="item.pausedHere" :disabled="busy" @change="emit('pauseHere', item, ($event.target as HTMLInputElement).checked)" >
						Paused in this browser
					</label>
				</div>
				<div class="flex shrink-0 items-center">
					<button type="button" class="btn-icon" :aria-label="`Move ${item.name} up`" :disabled="busy || index === 0" @click="emit('move', item, -1)">
						<ChevronUp class="size-4" aria-hidden="true" />
					</button>
					<button type="button" class="btn-icon" :aria-label="`Move ${item.name} down`" :disabled="busy || index === items.length - 1" @click="emit('move', item, 1)">
						<ChevronDown class="size-4" aria-hidden="true" />
					</button>
					<button type="button" class="btn-icon" :aria-label="`Edit ${item.name}`" :disabled="busy" @click="emit('edit', item)">
						<Pencil class="size-4" aria-hidden="true" />
					</button>
					<button type="button" class="btn-icon" :aria-label="`Duplicate ${item.name}`" :disabled="busy" @click="emit('duplicate', item)">
						<Copy class="size-4" aria-hidden="true" />
					</button>
					<button type="button" class="btn-icon" :aria-label="`Delete ${item.name}`" :disabled="busy" @click="emit('remove', item)">
						<Trash2 class="size-4" aria-hidden="true" />
					</button>
				</div>
			</li>
		</ul>
	</section>
</template>

<script setup lang="ts">
import { useId } from "vue";
import { ChevronDown, ChevronUp, Copy, Pencil, Trash2 } from "@lucide/vue";
import type { TriggerItem } from "../lib/triggers";
import { describeTrigger, type Names } from "../lib/format";

const props = defineProps<{ title: string; description: string; empty: string; items: TriggerItem[]; names: Names; busy: boolean }>();
const emit = defineEmits<{
	toggle: [item: TriggerItem, enabled: boolean];
	pauseHere: [item: TriggerItem, paused: boolean];
	move: [item: TriggerItem, direction: -1 | 1];
	edit: [item: TriggerItem];
	duplicate: [item: TriggerItem];
	remove: [item: TriggerItem];
}>();

const headingId = useId();

function describe(item: TriggerItem): string {
	return describeTrigger(item.definition, props.names);
}
</script>
