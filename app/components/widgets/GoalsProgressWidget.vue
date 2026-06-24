<template>
	<div class="flex gap-2 flex-wrap justify-center">
		<div v-for="goal in goalStatuses" :key="goal.name" class="flex flex-col items-center">
			<div :style="{ borderColor: goal.color }" class="md:p-2 rounded-xl border-4 md:m-3">
				<div class="flex items-center justify-between gap-1">
					<div class="flex flex-col p-1 md:min-w-45 min-w-25">
						<div class="lg:text-4xl md:text-xl text-lg font-bold text-center" :style="'color: ' + goal.color">
							{{ goal.name }}
						</div>
						<div class="flex justify-around items-center">
							<div class="md:text-2xl text-sm font-bold">
								{{ goal.formattedDuration }}
							</div>
							<div>
								<template v-if="goal.status === 'complete'">
									<Icon name="i-heroicons:check" :size="iconSize" style="color: greenyellow" />
								</template>
								<template v-if="goal.status === 'incomplete'">
									<Icon name="i-heroicons:minus" :size="iconSize" />
								</template>
								<template v-if="goal.status === 'over' || goal.status === 'fail'">
									<Icon name="i-heroicons:x-mark" :size="iconSize" style="color: red" />
								</template>
							</div>
						</div>
					</div>
				</div>
			</div>
		</div>
	</div>
</template>

<script setup lang="ts">
import type { DashboardWidgetConfig } from "~~/shared/widgets/config";
import type { dataGoalStatusType } from "~~/shared/types/dataGoalStatus.interface";

// Accept (and ignore) the shared config prop so the grid can pass it uniformly.
defineProps<{ config: DashboardWidgetConfig | null }>();

const { watchFetchError } = useApi();

// Today's per-goal statuses, computed server-side in the user's timezone — the
// same goal blocks the Day Summary screen shows.
const { data: goalStatuses, error } = await useFetch<dataGoalStatusType[]>("/api/composite/goals");
watchFetchError(error, "Couldn't load goals");

const { width } = useWindowSize();
const iconSize = computed(() => (width.value > 768 ? 50 : 25));
</script>
