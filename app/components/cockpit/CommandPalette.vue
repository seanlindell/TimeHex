<template>
	<UModal v-model:open="open" title="Command palette" description="Start a timer, jump to a page or create something." :ui="{ content: 'sm:max-w-xl bg-muted' }">
		<template #content>
			<UCommandPalette
				:groups="groups"
				placeholder="Bucket, page or action…"
				icon="i-lucide-command"
				close
				:ui="{ root: 'max-h-[min(88dvh,50rem)]' }"
				@update:open="open = $event"
			>
				<template #bucket-leading="{ item }">
					<span class="size-2.5 rounded-full shrink-0 self-center" :style="{ backgroundColor: item.color }" aria-hidden="true" />
				</template>
				<template #bucket-label="{ item }">
					<span class="readout font-semibold" :style="{ color: item.color }">{{ item.code }}</span>
					<span class="text-default ml-1.5">{{ item.name }}</span>
					<span v-if="item.running" class="text-xs text-muted ml-2">running</span>
				</template>
			</UCommandPalette>
		</template>
	</UModal>
</template>

<script setup lang="ts">
import type { CommandPaletteGroup, CommandPaletteItem } from "@nuxt/ui";
import type { Bucket } from "~~/shared/types/service/Bucket";

/**
 * ⌘K. Three groups: the buckets (selecting one starts or switches the timer
 * at once, with no tags — the quick path), every page, and the create forms.
 */
type PaletteItem = CommandPaletteItem & {
	color?: string;
	code?: string;
	name?: string;
	running?: boolean;
};

const { open, hide } = useCommandPalette();
const { loggedIn } = useUserSession();
const { watchFetchError } = useApi();
const { flow, isRunning } = useCurrentFlow();
const { startBucket } = useFlowStart();

// "Today" is the account's day, not the device's — see useAccountTimezone.
const { todayDateString } = useAccountTimezone();

const { data: buckets, error: bucketsError } = useFetch<Bucket[]>("/api/bucket/all", { immediate: loggedIn.value });
watchFetchError(bucketsError, "Couldn't load buckets");

async function go(to: string) {
	hide();
	await navigateTo(to);
}

async function pickBucket(bucketId: number) {
	hide();
	await startBucket(bucketId);
}

const groups = computed<CommandPaletteGroup<PaletteItem>[]>(() => [
	{
		id: "buckets",
		label: isRunning.value ? "Switch to" : "Start timer",
		items: (buckets.value ?? []).map((bucket) => ({
			label: `${bucket.Code} ${bucket.Name}`,
			slot: "bucket",
			code: bucket.Code,
			name: bucket.Name,
			color: bucket.Color,
			running: flow.value?.TimeBucketId === bucket.Id,
			onSelect: () => { pickBucket(bucket.Id); },
		})),
	},
	{
		id: "goto",
		label: "Go to",
		items: [
			{ label: "Dashboard", icon: "i-lucide-layout-dashboard", kbds: ["meta", "d"], onSelect: () => { go("/dashboard"); } },
			{ label: "Day", icon: "i-lucide-sun", onSelect: () => { go(`/day/${todayDateString.value}`); } },
			{ label: "Month", icon: "i-lucide-calendar-days", onSelect: () => { go("/monthreport"); } },
			{ label: "Query", icon: "i-lucide-search", onSelect: () => { go("/entryquery"); } },
			{ label: "Buckets", icon: "i-lucide-archive", kbds: ["meta", "b"], onSelect: () => { go("/buckets"); } },
			{ label: "Goals", icon: "i-lucide-target", kbds: ["meta", "g"], onSelect: () => { go("/goals"); } },
			{ label: "Tags", icon: "i-lucide-tag", onSelect: () => { go("/tags"); } },
			{ label: "Settings", icon: "i-lucide-settings", onSelect: () => { go("/settings"); } },
			{ label: "API documentation", icon: "i-lucide-book-open", onSelect: () => { go("/apidocumentation"); } },
		],
	},
	{
		id: "create",
		label: "Create",
		items: [
			{ label: "New entry", icon: "i-lucide-plus", onSelect: () => { go("/entry"); } },
			{ label: "New bucket", icon: "i-lucide-archive", onSelect: () => { go("/bucket"); } },
			{ label: "New goal", icon: "i-lucide-target", onSelect: () => { go("/goal"); } },
			{ label: "New tag", icon: "i-lucide-tag", onSelect: () => { go("/tag"); } },
		],
	},
]);
</script>
