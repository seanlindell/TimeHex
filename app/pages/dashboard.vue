<template>
	<div class="p-4">
		<div class="flex items-center justify-between gap-2 mb-4">
			<h1 class="text-2xl font-bold">Dashboard</h1>
			<div class="flex gap-2">
				<UButton
					v-if="editMode"
					icon="i-lucide-plus"
					color="neutral"
					variant="outline"
					class="cursor-pointer"
					@click="() => { pickerOpen = true }"
				>
					Add widget
				</UButton>
				<UButton
					:variant="editMode ? 'solid' : 'outline'"
					:icon="editMode ? 'i-lucide-check' : 'i-lucide-square-pen'"
					class="cursor-pointer"
					@click="toggleEdit"
				>
					{{ editMode ? "Done" : "Customize" }}
				</UButton>
			</div>
		</div>

		<ClientOnly>
			<WidgetGrid v-model="items" :edit-mode="editMode" @remove="removeWidget" />
		</ClientOnly>

		<p v-if="items.length === 0" class="text-center text-sm text-muted mt-10">
			{{
				editMode
					? 'Use the "Add widget" button to add your first widget.'
					: 'Your dashboard is empty — use the "Customize" button to add widgets.'
			}}
		</p>

		<UModal v-model:open="pickerOpen" title="Add a widget" description="Choose a widget to add to the end of your dashboard.">
			<template #body>
				<div class="grid gap-2">
					<UButton
						v-for="entry in catalogEntries"
						:key="entry.key"
						color="neutral"
						variant="outline"
						class="justify-between cursor-pointer"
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

const { loggedIn } = useUserSession();
if (!loggedIn.value) {
	navigateTo("/login");
}

const { run, watchFetchError } = useApi();

const items = ref<DashboardWidgetItem[]>([]);
const editMode = ref(false);
const pickerOpen = ref(false);

let uidCounter = 0;
const nextUid = () => `w${uidCounter++}`;

const catalogEntries = WIDGET_TYPES.map((key) => ({ key, ...WIDGET_CATALOG[key] }));

const { data, error } = await useFetch<DashboardWidgetView[]>("/api/dashboard/widgets");
watchFetchError(error, "Couldn't load your dashboard");

// Layout changes whose save has not finished. A refresh of every page's data
// (the header timer, Quick entry) refetches the layout too, and an answer
// read before the save landed would replace the edit, which the queued save
// would then write back.
let pendingEdits = 0;

watchEffect(() => {
	if (data.value && pendingEdits === 0) {
		items.value = data.value.map((widget) => ({
			uid: nextUid(),
			widgetType: widget.WidgetType,
			config: widget.Config,
		}));
	}
});

async function persist() {
	const saving = pendingEdits;
	await run(
		() =>
			$fetch<IActionResult<null>>("/api/dashboard/widgets", {
				method: "POST",
				body: {
					widgets: items.value.map((widget) => ({ widgetType: widget.widgetType, config: widget.config })),
				},
			}),
		{ errorTitle: "Couldn't save your dashboard" },
	);
	// Edits made while this save was in flight stay pending for the next one.
	pendingEdits -= saving;
}
const persistDebounced = useDebounceFn(persist, 600);

// Persist on any layout change (add / remove / reorder / config edit) while
// customising. The signature captures both uid order and each widget's config,
// and the save is an idempotent replace-all, so one debounced watcher covers
// everything.
watch(
	() => JSON.stringify(items.value.map((widget) => ({ uid: widget.uid, config: widget.config }))),
	() => {
		if (!editMode.value) return;
		pendingEdits++;
		persistDebounced();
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
