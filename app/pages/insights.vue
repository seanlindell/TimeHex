<template>
	<div>
		<PageHeader title="Insights" subtitle="Your widgets, arranged your way">
			<template #action>
				<div class="flex gap-2">
					<UButton
						v-if="editMode"
						icon="i-lucide-plus"
						color="neutral"
						variant="outline"
						@click="pickerOpen = true"
					>
						Add widget
					</UButton>
					<UButton
						:variant="editMode ? 'solid' : 'outline'"
						:icon="editMode ? 'i-lucide-check' : 'i-lucide-square-pen'"
						@click="toggleEdit"
					>
						{{ editMode ? "Done" : "Customize" }}
					</UButton>
				</div>
			</template>
		</PageHeader>

		<ClientOnly>
			<WidgetGrid v-model="items" :edit-mode="editMode" @remove="removeWidget" />
		</ClientOnly>

		<p v-if="items.length === 0" class="text-center text-sm text-muted mt-10">
			{{
				editMode
					? 'Use the "Add widget" button to add your first widget.'
					: 'Nothing here yet — use the "Customize" button to add widgets.'
			}}
		</p>

		<UModal v-model:open="pickerOpen" title="Add a widget" description="Choose a widget to add to the end of the board.">
			<template #body>
				<div class="grid gap-2">
					<UButton
						v-for="entry in catalogEntries"
						:key="entry.key"
						color="neutral"
						variant="outline"
						class="justify-between"
						@click="addWidget(entry.key)"
					>
						<span>{{ entry.title }}</span>
						<span class="text-xs text-muted capitalize">{{ entry.size }}</span>
					</UButton>
				</div>
			</template>
		</UModal>
	</div>
</template>

<script setup lang="ts">
import { useDebounceFn } from "@vueuse/core";
import WidgetGrid from "~/components/WidgetGrid.vue";
import type { DashboardWidgetItem } from "~/utils/widgets/registry";
import { WIDGET_CATALOG, WIDGET_TYPES, type WidgetType } from "~~/shared/widgets/catalog";
import type { DashboardWidgetView } from "~~/shared/types/view/DashboardWidgetView";
import type { IActionResult } from "~~/shared/types/view/interfaces/IActionResult";

// The widget board that used to be the dashboard. It keeps its storage
// (`/api/dashboard/widgets`) and every widget; only its address and its
// clothes changed.
const { run, watchFetchError } = useApi();

const items = ref<DashboardWidgetItem[]>([]);
const editMode = ref(false);
const pickerOpen = ref(false);

let uidCounter = 0;
const nextUid = () => `w${uidCounter++}`;

const catalogEntries = WIDGET_TYPES.map((key) => ({ key, ...WIDGET_CATALOG[key] }));

const { data, error } = await useFetch<DashboardWidgetView[]>("/api/dashboard/widgets");
watchFetchError(error, "Couldn't load your widgets");

watchEffect(() => {
	if (data.value) {
		items.value = data.value.map((widget) => ({
			uid: nextUid(),
			widgetType: widget.WidgetType,
			config: widget.Config,
		}));
	}
});

async function persist() {
	await run(
		() =>
			$fetch<IActionResult<null>>("/api/dashboard/widgets", {
				method: "POST",
				body: {
					widgets: items.value.map((widget) => ({ widgetType: widget.widgetType, config: widget.config })),
				},
			}),
		{ errorTitle: "Couldn't save your widgets" },
	);
}
const persistDebounced = useDebounceFn(persist, 600);

// Persist on any layout change (add / remove / reorder / config edit) while
// customising. The signature captures both uid order and each widget's config,
// and the save is an idempotent replace-all, so one debounced watcher covers
// everything.
watch(
	() => JSON.stringify(items.value.map((widget) => ({ uid: widget.uid, config: widget.config }))),
	() => {
		if (editMode.value) persistDebounced();
	},
);

function toggleEdit() {
	editMode.value = !editMode.value;
}

function addWidget(widgetType: WidgetType) {
	items.value.push({ uid: nextUid(), widgetType, config: null });
	pickerOpen.value = false;
}

function removeWidget(uid: string) {
	items.value = items.value.filter((widget) => widget.uid !== uid);
}
</script>
