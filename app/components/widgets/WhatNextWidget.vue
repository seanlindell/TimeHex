<template>
	<div class="space-y-3">
		<div class="flex items-center justify-between gap-2">
			<p class="text-sm text-muted">Next {{ formatSuggestionWindow(data?.WindowSeconds ?? 1800) }} · percentage points</p>
			<UButton icon="i-lucide-refresh-cw" aria-label="Refresh suggestions" variant="ghost" :loading="status === 'pending'" @click="refresh()" />
		</div>
		<p v-if="error" role="alert">Couldn't load suggestions. Try refreshing.</p>
		<template v-else-if="data">
			<p v-if="data.Goals.length === 0" class="text-sm">No goals today. Track whichever bucket you like.</p>
			<p v-else-if="!data.Suggestions.some(item => item.Gain > 0)" class="text-sm">No bucket increases today's completion in this window.</p>
			<p v-if="data.EndsAtMidnight" class="text-sm">This estimate stops at midnight.</p>
			<ol class="space-y-3" aria-label="Suggested buckets">
				<li v-for="item in data.Suggestions.slice(0, 5)" :key="item.BucketId">
					<div class="flex justify-between gap-2 min-w-0">
						<span class="min-w-0 wrap-anywhere"><strong>{{ item.Code }}</strong> {{ item.Name }}<span v-if="item.IsRunning"> · running</span></span>
						<strong class="shrink-0">{{ item.Gain > 0 ? '+' : '' }}{{ item.Gain }}%</strong>
					</div>
					<p v-for="goal in item.Goals" :key="goal.GoalId" class="text-sm text-muted wrap-anywhere">
						{{ goal.Name }}: {{ goal.Gain > 0 ? '+' : '' }}{{ goal.Gain }} points<span v-if="goal.OverMaximumAfter"> · would exceed maximum</span>
					</p>
				</li>
			</ol>
			<ul class="text-sm text-muted space-y-1">
				<li v-for="goal in data.Goals" :key="goal.GoalId" class="wrap-anywhere">
					{{ goal.Name }}: {{ goal.RemainingToMinimum == null ? 'no minimum' : formatDuration(goal.RemainingToMinimum) + ' to minimum' }};
					{{ goal.RoomBeforeMaximum == null ? 'no maximum' : formatDuration(goal.RoomBeforeMaximum) + ' before maximum' }}.
					<span v-if="!goal.MinimumReachableToday">Minimum cannot be reached today.</span>
				</li>
			</ul>
			<p class="text-xs text-muted">{{ formatDuration(data.SecondsLeftToday) }} left today. Includes the running timer's elapsed time. Refresh for a new estimate.</p>
		</template>
	</div>
</template>

<script setup lang="ts">
import type { DashboardWidgetConfig } from "~~/shared/widgets/config";
import type { WhatNextView } from "~~/shared/types/view/WhatNextView";
import formatDuration from "~/utils/formatDuration";
import formatSuggestionWindow from "~/utils/formatSuggestionWindow";

defineProps<{ config: DashboardWidgetConfig | null }>();
const { data, error, status, refresh } = await useFetch<WhatNextView>("/api/goal/whatnext");
</script>
