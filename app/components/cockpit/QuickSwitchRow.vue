<template>
	<section aria-label="Quick switch" class="panel p-2">
		<div class="flex items-baseline justify-between gap-2 px-1 pb-1.5">
			<h2 class="text-xs font-medium text-muted">Quick switch</h2>
			<span class="text-xs text-dimmed hidden sm:inline">One click starts the timer, or switches it</span>
		</div>

		<div v-if="buckets && buckets.length > 0" class="flex flex-wrap gap-1.5">
			<button
				v-for="bucket in buckets"
				:key="bucket.Id"
				type="button"
				class="group inline-flex items-center gap-2 px-2.5 py-1.5 rounded-sm border text-sm focus-ring transition-colors motion-reduce:transition-none"
				:class="isRunning(bucket) ? 'bg-elevated text-highlighted cursor-default' : 'border-default hover:bg-elevated hover:border-accented text-default cursor-pointer disabled:cursor-wait'"
				:style="isRunning(bucket) ? { borderColor: bucket.Color } : undefined"
				:aria-pressed="isRunning(bucket)"
				:aria-label="isRunning(bucket) ? `${bucket.Name}, running` : `Start ${bucket.Name}`"
				:disabled="pending || isRunning(bucket)"
				@click="startBucket(bucket.Id)"
			>
				<span class="size-2 rounded-full shrink-0" :style="{ backgroundColor: bucket.Color }" aria-hidden="true" />
				<span class="readout font-semibold" :style="{ color: bucket.Color }">{{ bucket.Code }}</span>
				<span class="text-muted group-hover:text-default hidden sm:inline">{{ bucket.Name }}</span>
				<!-- Client-only: the server's clock and the browser's never read the same second. -->
				<ClientOnly><span v-if="isRunning(bucket)" class="readout text-xs text-muted">{{ elapsed }}</span></ClientOnly>
			</button>
		</div>
		<p v-else-if="buckets" class="text-sm text-muted px-1 pb-1">
			No buckets yet. <NuxtLink to="/bucket" class="text-primary hover:underline focus-ring rounded-sm">Create one</NuxtLink> to start tracking.
		</p>
	</section>
</template>

<script setup lang="ts">
import { useTimestamp } from "@vueuse/core";
import type { Bucket } from "~~/shared/types/service/Bucket";

/**
 * A row of bucket chips. Clicking one starts the timer in that bucket, or
 * switches a running timer to it (banking the elapsed time as an entry), with
 * no description or tags — the fast path. The running bucket is highlighted.
 */
const { watchFetchError } = useApi();
const { data: buckets, error } = useFetch<Bucket[]>("/api/bucket/all");
watchFetchError(error, "Couldn't load buckets");

const { flow } = useCurrentFlow();
const { startBucket, pending } = useFlowStart();

function isRunning(bucket: Bucket): boolean {
	return flow.value?.Id != null && flow.value.TimeBucketId === bucket.Id;
}

const timeStamp = useTimestamp({ interval: 1000 });
const elapsed = computed(() => {
	if (!flow.value || flow.value.StartTime == null) return "";

	return formatFlowDuration(timeStamp.value, flow.value.StartTime);
});
</script>
