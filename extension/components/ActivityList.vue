<template>
	<section class="flex flex-col gap-2" aria-labelledby="activity-heading">
		<div class="flex items-center gap-2">
			<h3 id="activity-heading" class="me-auto font-semibold">Recent activity</h3>
			<button v-if="entries.length > 0" type="button" class="btn-outline" @click="clear">Clear</button>
		</div>
		<p class="muted text-sm">What triggers did as their pages came up, and why one did nothing. Kept in this browser only.</p>
		<p v-if="entries.length === 0" class="muted text-sm italic">Nothing yet.</p>
		<ul v-else class="card flex flex-col gap-2 text-sm">
			<li v-for="(entry, index) in entries" :key="`${entry.at}-${index}`" class="flex gap-3">
				<time class="muted shrink-0 tabular-nums" :datetime="new Date(entry.at).toISOString()">{{ timeOf(entry.at) }}</time>
				<p class="min-w-0">
					<span class="font-medium">{{ entry.trigger ?? "TimeHex" }}</span>
					<span v-if="entry.host" class="muted"> on {{ entry.host }}</span>:
					{{ describeOutcome(entry) }}
				</p>
			</li>
		</ul>
	</section>
</template>

<script setup lang="ts">
import { onMounted, onUnmounted, ref } from "vue";
import { chosenHourCycle, type ClockFormat } from "../../shared/utils/clockFormat";
import { activityItem, type ActivityEntry } from "../lib/storage";

const props = defineProps<{ clockFormat: ClockFormat }>();

const entries = ref<ActivityEntry[]>([]);
let unwatch: (() => void) | undefined;

function timeOf(at: number): string {
	const date = new Date(at);
	// Undefined under Automatic, which leaves the clock to the browser's locale.
	const hourCycle = chosenHourCycle(props.clockFormat);
	const sameDay = date.toDateString() === new Date().toDateString();
	return sameDay
		? date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit", hourCycle })
		: date.toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", hourCycle });
}

function describeOutcome(entry: ActivityEntry): string {
	switch (entry.outcome) {
		case "fired":
			return `ran${entry.detail ? `: ${entry.detail}` : "."}`;
		case "notMet":
			return "its conditions weren't met.";
		case "unknown":
			return `skipped, because its conditions couldn't be checked${entry.detail ? `: ${entry.detail}` : "."}`;
		case "failed":
			return `couldn't finish${entry.detail ? `: ${entry.detail}` : "."}`;
	}
}

async function clear(): Promise<void> {
	await activityItem.setValue([]);
}

onMounted(async () => {
	entries.value = await activityItem.getValue();
	unwatch = activityItem.watch((value) => (entries.value = value ?? []));
});

onUnmounted(() => unwatch?.());
</script>
