<template>
	<!-- The root stretches to the tallest block in the row (flex default), and the
	card fills it so every block matches heights even when only some show the
	override line. The goal link and override link stay siblings so interactive
	controls are never nested (FE-10). -->
	<div class="flex flex-col items-center max-w-full min-w-0">
		<div
			:style="{ borderColor: goal.color }"
			class="flex-1 flex flex-col justify-center max-w-full min-w-0 md:p-2 rounded-xl border-4 md:m-3"
		>
			<NuxtLink
				:to="`/goal/${goal.goalId}`"
				class="flex-1 flex flex-col justify-center p-1 md:min-w-45 min-w-25 max-w-full min-w-0 rounded-lg transition-colors duration-200 motion-reduce:transition-none hover:bg-elevated cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
			>
				<span class="sr-only">Edit goal </span>
				<div class="lg:text-4xl md:text-xl text-lg font-bold text-center wrap-anywhere" :style="'color: ' + goal.color">
					{{ goal.name }}
				</div>{{ " " }}
				<div class="flex justify-around items-center gap-1">
					<div class="md:text-2xl text-sm font-bold">
						{{ goal.formattedDuration }}
					</div>
					<!-- Sized by breakpoint in CSS: a size read from the window in script differs between the server and the browser (#246). -->
					<div aria-hidden="true">
						<template v-if="goal.status === 'complete'">
							<Icon name="i-lucide-check" class="text-[25px] md:text-[50px]" style="color: greenyellow" />
						</template>
						<template v-if="goal.status === 'incomplete'">
							<Icon name="i-lucide-minus" class="text-[25px] md:text-[50px]" />
						</template>
						<template v-if="goal.status === 'over' || goal.status === 'fail'">
							<Icon name="i-lucide-x" class="text-[25px] md:text-[50px]" style="color: red" />
						</template>
					</div>
				</div>
			</NuxtLink>
			<UTooltip v-if="goal.overrideId != null" :text="goal.overrideReason ?? 'Goal override'">
				<ULink
					:to="`/goaloverride/${goal.overrideId}`"
					class="inline-flex items-center justify-center min-h-6 w-full px-1 text-center md:text-sm text-xs font-semibold text-muted hover:text-highlighted rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
				>
					(Goal Override Active)
				</ULink>
			</UTooltip>
			<UTooltip v-else-if="goal.goalAddedUpdated" text="Goal added or updated this day">
				<div class="w-full px-1 text-center md:text-sm text-xs font-semibold text-muted">
					(Goal Added/Updated)
				</div>
			</UTooltip>
		</div>
	</div>
</template>

<script setup lang="ts">
import type { dataGoalStatusType } from "~~/shared/types/dataGoalStatus.interface";

defineProps<{
	goal: dataGoalStatusType;
}>();
</script>
