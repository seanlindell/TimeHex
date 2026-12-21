<template>
	<div class="flex gap-2 flex-wrap justify-center">
		<div v-for="goal in goals" :key="goal.Id" class="max-w-full min-w-0">

			<NuxtLink :to="`/goal/${goal.Id}`" :style="{ borderColor: goal.Color }" class="block max-w-full min-w-0 md:p-2 rounded-xl border-4 md:m-3 cursor-pointer hover:bg-elevated focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary" :aria-label="`Edit goal ${goal.Code} ${goal.Name}${goal.Favorite ? ' (favorite)' : ''}`">
				<div class="flex items-center justify-between gap-1 min-w-0">
					<div class="flex flex-col gap-2 p-3 md:min-w-40 min-w-27 max-w-full min-w-0">
						<div class="md:text-5xl text-2xl font-bold text-center wrap-anywhere" :style="'color: ' + goal.Color">{{ goal.Code }}</div>
						<!-- A real space, so the text reads "CODE Name" like the aria-label (WCAG 2.5.3, axe label-content-name-mismatch). A flex column does not render it. -->
						{{ " " }}
						<div class="lg:text-2xl md:text-xl text-sm font-bold text-center wrap-anywhere">{{ goal.Name }}</div>
					</div>

					<div class="flex gap-4 justify-end items-center shrink-0">
						<!-- Lucide has no solid star: the favourite is the same outline, filled. That needs the inline SVG, as the default CSS mask has no path to fill. -->
						<!-- Sized by breakpoint in CSS: a size read from the window in script differs between the server and the browser (#246). -->
						<Icon :style="{color: goal.Color}" name="i-lucide-star" mode="svg" class="text-[25px] md:text-[50px]" :class="{ '[&_path]:fill-current': goal.Favorite }" aria-hidden="true" />
					</div>
				</div>
			</NuxtLink>
		</div>
	</div>
</template>

<script setup lang="ts">
import type { Goal } from "~~/shared/types/service/Goal";

const { watchFetchError } = useApi();
const { data: goals, error: goalsError } = useFetch<Goal[]>("/api/goal/all");
watchFetchError(goalsError, "Couldn't load goals");
</script>
