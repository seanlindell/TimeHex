<template>
	<div>
		<PageHeader title="Home" :subtitle="todayLabel">
			<template #action>
				<UButton class="hidden md:inline-flex" size="lg" :icon="isRunning ? 'i-lucide-arrow-left-right' : 'i-lucide-play'" @click="show">
					{{ isRunning ? "Switch" : "Start" }}
				</UButton>
			</template>
		</PageHeader>

		<section aria-labelledby="buckets-heading">
			<h2 id="buckets-heading" class="sr-only">Buckets</h2>
			<div class="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3 md:gap-4">
				<div class="col-span-2 row-span-2 flex flex-col">
					<RunningTile v-if="flow != null && flow.Id != null" :flow="flow" :buckets="buckets" :tags="tags" :flow-tags="flowTags" class="flex-1" />
					<div v-else class="surface flex flex-1 flex-col justify-between p-5 md:p-6 min-h-56 md:min-h-64 border-dashed">
						<div>
							<div class="text-xs font-medium text-muted">Nothing running</div>
							<h2 class="mt-1 text-2xl md:text-3xl font-semibold tracking-tight text-highlighted">Tap a bucket to start</h2>
						</div>
						<div class="text-5xl md:text-7xl font-semibold tracking-tight tabular leading-none text-dimmed">0:00:00</div>
						<p class="text-sm text-muted">Need a description or tags? Open the <button type="button" class="font-medium text-primary underline-offset-2 hover:underline cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary rounded-sm" @click="show">timer sheet</button> instead.</p>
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
					v-if="buckets.length === 0"
					to="/bucket"
					class="flex min-h-32 md:min-h-36 flex-col items-center justify-center gap-2 rounded-tile border-2 border-dashed border-accented text-muted hover:border-primary hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
				>
					<UIcon name="i-lucide-plus" class="size-6" aria-hidden="true" />
					<span class="text-sm font-medium">New bucket</span>
				</NuxtLink>
			</div>
		</section>

		<section class="mt-8 md:mt-10" aria-labelledby="today-heading">
			<div class="flex items-baseline justify-between mb-3">
				<h2 id="today-heading" class="text-lg font-semibold text-highlighted">Today</h2>
				<NuxtLink :to="`/day/${todayDateString}`" class="text-sm font-medium text-primary hover:underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary rounded-sm">All entries</NuxtLink>
			</div>
			<div class="surface p-5 md:p-6 flex flex-col sm:flex-row items-center gap-6 md:gap-10">
				<CompletionRing :value="percentage" :size="168" label="of goals" />
				<div v-if="goalStatuses.length > 0" class="flex gap-1 overflow-x-auto max-w-full pb-1 -mx-2 px-2">
					<GoalJar v-for="goal in goalStatuses" :key="goal.goalId" :goal="goal" />
				</div>
				<p v-else class="text-sm text-muted">
					No goals for today yet. <NuxtLink to="/goal" class="font-medium text-primary hover:underline underline-offset-2">Create one</NuxtLink> to see it fill here.
				</p>
			</div>
		</section>
	</div>
</template>

<script setup lang="ts">
import { useIntervalFn } from "@vueuse/core";
import type { dataGoalStatusType } from "~~/shared/types/dataGoalStatus.interface";

/**
 * Home: the bucket tiles, with the running one raised and the clock inside
 * it, then today's goals as jars beside the day's completion ring. Tapping a
 * tile starts the timer there with no tags; the timer sheet (⌘S, or the Timer
 * button on a phone) is the way to start with a description and tags.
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

// A timer started elsewhere (the phone, the API) shows up within half a minute.
useIntervalFn(() => {
	if (!sheetOpen.value) refreshFlow();
}, 30000);
</script>
