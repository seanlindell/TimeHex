<template>
	<div>
		<PageHeader title="Home" :subtitle="todayLabel">
			<template #action>
				<UButton class="hidden md:inline-flex" size="lg" :icon="isRunning ? 'i-lucide-arrow-left-right' : 'i-lucide-play'" @click="show">
					{{ isRunning ? "Switch with details" : "Start with details" }}
				</UButton>
			</template>
		</PageHeader>

		<section aria-labelledby="buckets-heading">
			<h2 id="buckets-heading" class="sr-only">Buckets</h2>
			<div class="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 md:gap-4">
				<div class="col-span-2 row-span-2 flex flex-col">
					<RunningTile v-if="flow != null && flow.Id != null" :flow="flow" :buckets="buckets" :tags="tags" :flow-tags="flowTags" class="flex-1" />
					<div v-else class="flex flex-1 flex-col justify-between rounded-tile border-2 border-dashed border-accented p-4 md:p-6 min-h-56 md:min-h-64">
						<div>
							<div class="text-xs font-medium text-muted">Nothing running</div>
							<div class="mt-1 text-2xl md:text-3xl font-semibold tracking-tight text-highlighted">Tap a bucket to start</div>
						</div>
						<div class="text-5xl md:text-6xl xl:text-7xl font-semibold tracking-tight tabular leading-none text-dimmed" aria-hidden="true">0:00:00</div>
						<p class="text-sm text-muted">A tap starts the clock with no description or tags. To add them, use the timer sheet.</p>
					</div>
				</div>

				<BucketTile
					v-for="bucket in idleBuckets"
					:key="bucket.Id"
					:bucket="bucket"
					:disabled="starting"
					:aria-label="`${isRunning ? 'Switch to' : 'Start'} ${bucket.Name}`"
					@select="tap(bucket.Id)"
				/>

				<NuxtLink
					to="/bucket"
					class="flex min-h-32 md:min-h-36 flex-col items-center justify-center gap-2 rounded-tile border-2 border-dashed border-accented text-muted hover:border-primary hover:text-primary transition-colors motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
				>
					<UIcon name="i-lucide-plus" class="size-6" aria-hidden="true" />
					<span class="text-sm font-medium">New bucket</span>
				</NuxtLink>
			</div>
		</section>

		<section class="mt-8 md:mt-10" aria-labelledby="today-heading">
			<div class="flex items-baseline justify-between mb-3">
				<h2 id="today-heading" class="text-lg font-semibold text-highlighted">Today</h2>
				<NuxtLink :to="`/day/${todayDateString}`" class="text-sm font-medium text-primary hover:underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary rounded-full">All entries</NuxtLink>
			</div>
			<div class="grid gap-3 md:gap-4 lg:grid-cols-[auto_1fr_18rem]">
				<div class="surface p-5 md:p-6 flex items-center justify-center">
					<CompletionRing :value="percentage" :size="176" label="of goals" />
				</div>

				<div class="surface min-w-0 p-4 md:p-5 flex flex-col">
					<h3 class="text-sm font-semibold text-highlighted px-1">Goals</h3>
					<div v-if="goalStatuses.length > 0" class="flex flex-1 items-center gap-1 overflow-x-auto pt-3 pb-1">
						<GoalJar v-for="goal in goalStatuses" :key="goal.goalId" :goal="goal" />
					</div>
					<p v-else class="flex-1 text-sm text-muted px-1 pt-3">
						No goals apply today. <NuxtLink to="/goal" class="font-medium text-primary hover:underline underline-offset-2">Create one</NuxtLink> and it fills up here.
					</p>
				</div>

				<div class="surface min-w-0 p-4 md:p-5">
					<div class="flex items-baseline justify-between px-1">
						<h3 class="text-sm font-semibold text-highlighted">Tracked</h3>
						<span class="text-sm font-semibold tabular text-highlighted">{{ formatDuration(trackedSeconds) }}</span>
					</div>
					<ul v-if="bucketTotals.length > 0" class="mt-3 flex flex-col gap-2.5">
						<li v-for="total in bucketTotals" :key="total.code" class="px-1">
							<div class="flex items-center gap-2 text-sm">
								<span class="size-2.5 rounded-full shrink-0" :style="{ backgroundColor: total.color }" aria-hidden="true" />
								<span class="font-medium text-default truncate">{{ total.name }}</span>
								<span class="ml-auto text-muted tabular">{{ formatDuration(total.seconds) }}</span>
							</div>
							<div class="mt-1.5 h-1.5 rounded-full bg-accented overflow-hidden" aria-hidden="true">
								<div class="h-full rounded-full" :style="{ width: `${(total.seconds / longestSeconds) * 100}%`, backgroundColor: total.color }" />
							</div>
						</li>
					</ul>
					<p v-else class="mt-3 px-1 text-sm text-muted">Nothing banked yet today.</p>
				</div>
			</div>
		</section>
	</div>
</template>

<script setup lang="ts">
import { useIntervalFn } from "@vueuse/core";
import formatDuration from "~/utils/formatDuration";
import type { dataGoalStatusType } from "~~/shared/types/dataGoalStatus.interface";
import type { EntryView } from "~~/shared/types/view/EntryView";

/**
 * Home: the bucket tiles, with the running one raised and the clock inside
 * it, then today at a glance — the day's completion ring, the goals as jars
 * and what has been banked per bucket. Tapping a tile starts the timer there
 * with no tags; the timer sheet (⌘S, the header button, or the Timer button on
 * a phone) is the way to start with a description and tags.
 */
const { flow, buckets, tags, flowTags, isRunning, refreshFlow, start } = useFlowData();
const { show, open: sheetOpen } = useTimerSheet();
const { now, todayDateString } = useAccountTimezone();
const { watchFetchError } = useApi();

const todayLabel = computed(() => now().toFormat("cccc, LLLL d"));

const idleBuckets = computed(() => buckets.value.filter((bucket) => bucket.Id !== flow.value?.TimeBucketId));

const starting = ref(false);

async function tap(bucketId: number) {
	if (starting.value) return;
	await start(bucketId, { pending: starting });
}

// Today's goals and the day percentage, computed server-side in the account's
// timezone — the same numbers the Today page shows.
const { data: goalData, error: goalsError } = useFetch<dataGoalStatusType[]>("/api/composite/goals", { key: "composite-goals" });
watchFetchError(goalsError, "Couldn't load today's goals");
const goalStatuses = computed(() => goalData.value ?? []);

const { data: percentageData, error: percentageError } = useFetch<{ percentage: number }>("/api/composite/percentage", { key: "composite-percentage" });
watchFetchError(percentageError, "Couldn't load today's progress");
const percentage = computed(() => percentageData.value?.percentage ?? 0);

// What has been banked today, per bucket, longest first.
const { data: entryData, error: entriesError } = useFetch<EntryView[]>("/api/entry/today", { key: "entries-today" });
watchFetchError(entriesError, "Couldn't load today's entries");

const bucketTotals = computed(() => {
	const totals = new Map<string, { code: string; name: string; color: string; seconds: number }>();
	for (const entry of entryData.value ?? []) {
		const code = entry.TimeBucketCode ?? "";
		const total = totals.get(code) ?? { code, name: entry.TimeBucketName ?? code, color: entry.TimeBucketColor ?? "#5f7a70", seconds: 0 };
		total.seconds += entry.EndTime - entry.StartTime;
		totals.set(code, total);
	}
	return [...totals.values()].sort((a, b) => b.seconds - a.seconds);
});

const trackedSeconds = computed(() => bucketTotals.value.reduce((sum, total) => sum + total.seconds, 0));
const longestSeconds = computed(() => Math.max(1, ...bucketTotals.value.map((total) => total.seconds)));

// A timer started elsewhere (the phone, the API) shows up within half a minute.
useIntervalFn(() => {
	if (!sheetOpen.value) refreshFlow();
}, 30000);
</script>
