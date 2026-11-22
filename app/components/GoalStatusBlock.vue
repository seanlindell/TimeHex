<template>
	<!-- The root stretches to the tallest block in the row (flex default), and the
	card fills it so every block matches heights even when only some show the
	override line. -->
	<div class="flex flex-col items-center">
		<div
			:style="{ borderColor: goal.color }"
			class="flex-1 flex items-center md:p-2 rounded-xl border-4 md:m-3 transition-all duration-200 hover:bg-elevated cursor-pointer"
			@click="navigateTo(`/goal/${goal.goalId}`)"
		>
			<div class="flex items-center justify-between gap-1">
				<div class="flex flex-col p-1 md:min-w-45 min-w-25">
					<div class="lg:text-4xl md:text-xl text-lg font-bold text-center" :style="'color: ' + goal.color">
						{{ goal.name }}
					</div>
					<div class="flex justify-around items-center">
						<div class="md:text-2xl text-sm font-bold">
							{{ goal.formattedDuration }}
						</div>
						<!-- Sized by breakpoint in CSS: a size read from the window in script differs between the server and the browser (#246). -->
						<div>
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
					<UTooltip v-if="goal.overrideId != null" :text="goal.overrideReason ?? 'Goal override'">
						<ULink
							:to="`/goaloverride/${goal.overrideId}`"
							class="w-full text-center md:text-sm text-xs font-semibold text-muted hover:text-highlighted"
							@click.stop
						>
							(Goal Override Active)
						</ULink>
					</UTooltip>
					<UTooltip v-else-if="goal.goalAddedUpdated" text="Goal added or updated this day">
						<div class="w-full text-center md:text-sm text-xs font-semibold text-muted">
							(Goal Added/Updated)
						</div>
					</UTooltip>
				</div>
			</div>
		</div>
	</div>
</template>

<script setup lang="ts">
import type { dataGoalStatusType } from "~~/shared/types/dataGoalStatus.interface";

defineProps<{
	goal: dataGoalStatusType;
}>();
</script>
