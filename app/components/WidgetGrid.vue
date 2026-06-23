<template>
	<div ref="containerEl" class="grid grid-cols-1 md:grid-cols-2 gap-4">
		<!-- No items-start: grid items stretch, so paired small widgets share a row height. -->
		<div v-for="widget in widgets" :key="widget.uid" :class="cellClass(widget.widgetType)">
			<div class="border border-default rounded-lg p-4 relative h-full">
				<!-- Edit controls sit in the corner (absolute) so they don't push the centered title off-centre. -->
				<div v-if="editMode" class="absolute top-2 right-2 flex items-center gap-1 z-10">
					<UButton
						v-if="registry[widget.widgetType].configComponent"
						icon="i-heroicons:cog-6-tooth"
						color="neutral"
						variant="ghost"
						size="xs"
						class="cursor-pointer"
						aria-label="Widget settings"
						@click="openConfig(widget.uid)"
					/>
					<UButton
						class="widget-drag-handle cursor-grab active:cursor-grabbing"
						icon="i-heroicons:bars-3"
						color="neutral"
						variant="ghost"
						size="xs"
						aria-label="Drag to reorder"
					/>
					<UButton
						icon="i-heroicons:x-mark"
						color="error"
						variant="ghost"
						size="xs"
						class="cursor-pointer"
						aria-label="Remove widget"
						@click="emit('remove', widget.uid)"
					/>
				</div>

				<div
					class="flex items-center justify-center gap-2 mb-3 cursor-pointer select-none"
					@click="toggleCollapsed(widget.uid)"
				>
					<h3 class="text-2xl font-bold text-center">{{ registry[widget.widgetType].title }}</h3>
					<UIcon
						name="i-heroicons:chevron-down"
						class="size-7 shrink-0 transition-transform duration-300"
						:class="isCollapsed(widget.uid) ? 'rotate-0' : 'rotate-180'"
					/>
				</div>

				<UCollapsible :open="!isCollapsed(widget.uid)" :unmount-on-hide="false">
					<template #content>
						<component :is="registry[widget.widgetType].component" :config="widget.config" />
					</template>
				</UCollapsible>
			</div>
		</div>

		<!-- Per-widget settings, opened from the gear button. The config editor a
		     widget registers v-models the widget's own config object. -->
		<UModal v-model:open="configOpen" :title="configTitle">
			<template #body>
				<component :is="configComponent" v-model="configModel" />
			</template>
		</UModal>
	</div>
</template>

<script setup lang="ts">
import { useSortable } from "@vueuse/integrations/useSortable";
import { WIDGET_REGISTRY as registry, type DashboardWidgetItem } from "~/utils/widgets/registry";
import type { WidgetType } from "~~/shared/widgets/catalog";
import type { DashboardWidgetConfig } from "~~/shared/widgets/config";

const widgets = defineModel<DashboardWidgetItem[]>({ required: true });
const props = defineProps<{ editMode: boolean }>();
const emit = defineEmits<{ remove: [uid: string] }>();

const containerEl = ref<HTMLElement | null>(null);

// --- Per-widget config editing ----------------------------------------------
// A gear button opens a modal whose body is the config editor the widget
// registered. The editor v-models the widget's own `config`; mutating that
// nested object is reactive, so the parent's persist watcher picks it up.
const configOpen = ref(false);
const configUid = ref<string | null>(null);
const configWidget = computed(() => widgets.value.find((widget) => widget.uid === configUid.value) ?? null);
const configComponent = computed(() =>
	configWidget.value ? registry[configWidget.value.widgetType].configComponent : null,
);
const configTitle = computed(() =>
	configWidget.value ? `${registry[configWidget.value.widgetType].title} settings` : "Widget settings",
);
const configModel = computed<DashboardWidgetConfig | null>({
	get: () => configWidget.value?.config ?? null,
	set: (value) => {
		if (configWidget.value) configWidget.value.config = value;
	},
});

function openConfig(uid: string) {
	configUid.value = uid;
	configOpen.value = true;
}

// Sortable reorders `widgets` in place on drag; the parent owns the array and
// persists when it changes. Dragging is restricted to the handle and disabled
// outside edit mode.
const { option } = useSortable(containerEl, widgets, {
	handle: ".widget-drag-handle",
	animation: 150,
	// Initial state: Sortable mounts after setup, so the watcher below can't set
	// this in time — seed it here so dragging starts off outside edit mode.
	disabled: !props.editMode,
});
watch(() => props.editMode, (on) => option("disabled", !on));

// --- Collapsing -------------------------------------------------------------
// Every widget can collapse. On a wide screen two small widgets share a grid
// row, so collapsing one collapses its row-mate too and the pair keeps a
// matching height. We pack the ordered widgets into rows exactly as the 2-col
// grid does (small = 1 col, large/flexible = 2 cols, sparse placement) to find
// each widget's row-mates.
const isFullWidth = (type: WidgetType): boolean => registry[type].size !== "small";
const isWide = useMediaQuery("(min-width: 768px)"); // Tailwind's md breakpoint

const rowMates = computed(() => {
	const map = new Map<string, string[]>();
	let row: string[] = [];
	let cols = 0;
	const closeRow = () => {
		for (const uid of row) map.set(uid, row);
		row = [];
		cols = 0;
	};
	for (const widget of widgets.value) {
		const span = isFullWidth(widget.widgetType) ? 2 : 1;
		if (cols + span > 2 && row.length > 0) closeRow();
		row.push(widget.uid);
		cols += span;
		if (cols >= 2) closeRow();
	}
	if (row.length > 0) closeRow();
	return map;
});

const collapsed = ref<Record<string, boolean>>({});
const isCollapsed = (uid: string): boolean => collapsed.value[uid] === true;
function toggleCollapsed(uid: string): void {
	const target = !isCollapsed(uid);
	// Wide screen: collapse the whole grid row together. Narrow (one per row):
	// just this widget.
	const uids = isWide.value ? (rowMates.value.get(uid) ?? [uid]) : [uid];
	for (const u of uids) collapsed.value[u] = target;
}

// Size class → grid placement. Base grid is one column (mobile = one per row);
// at md+ it is two columns: small spans one, flexible/large span both, and large
// is hidden on mobile.
function cellClass(type: WidgetType): string {
	const size = registry[type].size;
	if (size === "flexible") return "md:col-span-2";
	if (size === "large") return "hidden md:block md:col-span-2";
	return "";
}
</script>
