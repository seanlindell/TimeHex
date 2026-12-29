<template>
	<div>
		<PageHeader title="Dashboard">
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
				:color="editMode ? 'primary' : 'neutral'"
				:variant="editMode ? 'solid' : 'outline'"
				:icon="editMode ? 'i-lucide-check' : 'i-lucide-square-pen'"
				class="cursor-pointer"
				@click="toggleEdit"
			>
				{{ editMode ? "Done" : "Customize" }}
			</UButton>
		</PageHeader>

		<ClientOnly>
			<WidgetGrid v-model="items" :edit-mode="editMode" @remove="removeWidget" />
		</ClientOnly>

		<EmptyState
			v-if="items.length === 0"
			icon="i-lucide-layout-dashboard"
			title="Your dashboard is empty"
			:body="editMode ? 'Use the “Add widget” button to add your first widget.' : 'Use the “Customize” button to choose what you see here.'"
		/>

		<UModal v-model:open="pickerOpen" title="Add a widget" description="Choose a widget to add to the end of your dashboard.">
			<template #body>
				<div class="grid gap-2">
					<UButton
						v-for="entry in catalogEntries"
						:key="entry.key"
						color="neutral"
						variant="outline"
						class="gap-3.5 p-3 rounded-xl text-left cursor-pointer"
						@click="addWidget(entry.key)"
					>
						<Icon :name="entry.icon" class="shrink-0 text-2xl text-primary" aria-hidden="true" />
						<span class="min-w-0 flex-1">
							<span class="block text-base font-bold text-highlighted">{{ entry.title }}</span>{{ " " }}
							<span class="block text-sm font-normal text-muted">{{ entry.summary }}</span>
						</span>{{ " " }}
						<span class="shrink-0 text-xs font-normal text-muted">{{ entry.size === "small" ? "Half width" : "Full width" }}</span>
					</UButton>
				</div>
			</template>
		</UModal>
	</div>
</template>

<script setup lang="ts">
import WidgetGrid from "~/components/WidgetGrid.vue";
import { WIDGET_REGISTRY, type DashboardWidgetItem } from "~/utils/widgets/registry";
import { WIDGET_TYPES, type WidgetType } from "~~/shared/widgets/catalog";
import type { DashboardWidgetView } from "~~/shared/types/view/DashboardWidgetView";
import type { IActionResult } from "~~/shared/types/view/interfaces/IActionResult";

const { user } = useUserSession();
useHead({ title: "Dashboard" });

// Every sign-in lands here; a page that sent the person to sign in (the
// browser extension's /connect) asked to be returned to afterwards.
const signInReturn = useSignInReturn();
onMounted(() => {
	const target = signInReturn.take();
	if (target != null) void navigateTo(target, { replace: true });
});

const { run, watchFetchError } = useApi();

const items = ref<DashboardWidgetItem[]>([]);
const editMode = ref(false);
const pickerOpen = ref(false);

let uidCounter = 0;
const nextUid = () => `w${uidCounter++}`;

const catalogEntries = WIDGET_TYPES.map((key) => ({ key, ...WIDGET_REGISTRY[key] }));

// A refresh of every page's data (the header timer, Quick entry) refetches the
// layout too. A read is applied only when it cannot be older than this page's
// own edits: nothing unsaved or being saved when it was sent, and no edit
// since. Otherwise it could put back a layout an edit replaced, which the next
// save would then write. A layout saved in another tab still comes through.
let edits = 0; // layout changes made here
let savedEdits = 0; // how many of them the last successful save covered
let readIsClean = true;
let readWasSettled = true;
let editsAtRead = 0;
// The signature the last applied server layout produced, until the watcher
// below has seen it once: that one change is not an edit.
let serverSignature: string | null = null;
// Debounced by hand so that leaving the page can send a waiting save at once:
// a timer left to fire later would queue it only after a dashboard opened in
// the meantime had read, and then saved over, the layout it replaces.
let persistTimer: ReturnType<typeof setTimeout> | undefined;

// Saves still queued from a dashboard the user has left land first: reading
// before them would show, and then save over, the layout they replace.
if (import.meta.client) await dashboardSaves.drained();

const { data, error, refresh: refreshLayout } = await useFetch<DashboardWidgetView[]>("/api/dashboard/widgets", {
	onRequest() {
		readWasSettled = dashboardSaves.pending === 0 && persistTimer === undefined;
		readIsClean = readWasSettled && savedEdits === edits;
		editsAtRead = edits;
	},
});
watchFetchError(error, "Couldn't load your dashboard");

/** JSON with object keys sorted: jsonb hands a config back in its own key order. */
function stableJson(value: unknown): string {
	return JSON.stringify(value, (_key, inner: unknown) =>
		inner && typeof inner === "object" && !Array.isArray(inner)
			? Object.fromEntries(Object.entries(inner).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
			: inner,
	);
}

// The signature captures both uid order and each widget's config.
const layoutSignature = () =>
	JSON.stringify(items.value.map((widget) => ({ uid: widget.uid, config: widget.config })));

// Persist on any layout change (add / remove / reorder / config edit) while
// customising. The save is an idempotent replace-all, so one debounced watcher
// covers everything. A layout just taken from the server is not an edit, but
// a later edit that happens to restore it is. Set up before the layout watcher
// below, so it also sees the first layout that watcher applies.
watch(layoutSignature, (signature) => {
	if (signature === serverSignature) {
		serverSignature = null;
		return;
	}
	if (!editMode.value) return;
	edits++;
	persistDebounced();
});

function matchesCurrentLayout(layout: DashboardWidgetView[]): boolean {
	return (
		layout.length === items.value.length &&
		layout.every(
			(widget, i) =>
				widget.WidgetType === items.value[i]!.widgetType &&
				stableJson(widget.Config) === stableJson(items.value[i]!.config),
		)
	);
}

watch(
	data,
	(layout) => {
		if (!layout || edits !== editsAtRead) return;
		// The same layout again (most refreshes) keeps the widgets mounted, with
		// their collapsed state and view toggles; only a change replaces them.
		// If an earlier save committed on the server but its response was lost,
		// a settled read that already matches our layout confirms those edits.
		if (matchesCurrentLayout(layout)) {
			if (readWasSettled) savedEdits = Math.max(savedEdits, editsAtRead);
			return;
		}
		if (!readIsClean) return;
		const before = layoutSignature();
		items.value = layout.map((widget) => ({
			uid: nextUid(),
			widgetType: widget.WidgetType,
			config: widget.Config,
		}));
		const after = layoutSignature();
		serverSignature = after === before ? null : after;
	},
	{ immediate: true },
);

async function save() {
	const covers = edits;
	const result = await run(
		() =>
			$fetch<IActionResult<null>>("/api/dashboard/widgets", {
				method: "POST",
				body: {
					widgets: items.value.map((widget) => ({ widgetType: widget.widgetType, config: widget.config })),
				},
			}),
		{ errorTitle: "Couldn't save your dashboard" },
	);
	if (result?.Success) savedEdits = Math.max(savedEdits, covers);
}
// One save at a time across every mount of the page (`dashboardSaves`), each
// sending the layout as it is when it starts, so an older replace-all never
// lands after a newer one.
function persist() {
	// Only for the account that made the edit (see `dashboardSaves.enqueue`).
	const account = user.value?.id;
	dashboardSaves.enqueue(save, () => account != null && user.value?.id === account);
}
function persistNow() {
	clearTimeout(persistTimer);
	persistTimer = undefined;
	persist();
}
function persistDebounced() {
	clearTimeout(persistTimer);
	persistTimer = setTimeout(persistNow, 600);
}
onBeforeUnmount(() => {
	if (persistTimer !== undefined) persistNow();
});

let enteringEdit = false;
async function toggleEdit() {
	// Every save replaces the whole layout, so customizing starts from the
	// layout as stored now, not as this page loaded it: a widget added on the
	// phone meanwhile would otherwise be saved away by the first edit here
	// (#292). The read is applied only when nothing here is unsaved (above).
	if (!editMode.value) {
		if (enteringEdit) return;
		enteringEdit = true;
		try {
			await refreshLayout();
		} finally {
			enteringEdit = false;
		}
		// Not on a layout that could not be re-read: its first save would
		// replace whatever was stored. The failure is already on screen.
		if (error.value != null) return;
	}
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
