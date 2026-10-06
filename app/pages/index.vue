<template>
	<div class="flex-1 flex flex-col">
		<header class="flex items-center justify-between px-5 py-4 md:px-10">
			<span class="text-lg font-bold text-primary leading-none">TimeHex</span>
			<div class="flex items-center gap-2">
				<ColorModeButton />
				<UButton to="/login" color="neutral" variant="outline" size="sm">Log in</UButton>
				<UButton to="/signup" size="sm">Sign up</UButton>
			</div>
		</header>

		<section class="flex-1 grid items-center gap-10 px-5 py-10 md:px-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] max-w-[1200px] w-full mx-auto">
			<div class="flex flex-col gap-6 max-w-xl">
				<h1 class="text-4xl md:text-5xl font-semibold leading-[1.05] tracking-tight">Your day, on instruments.</h1>
				<p class="text-lg text-muted leading-relaxed">
					TimeHex keeps the timer and today's goals in view on every page, the way a cockpit keeps its primary instruments in front of you whatever you are doing. Start, switch and read your day without leaving the keyboard.
				</p>
				<div class="flex flex-wrap items-center gap-3">
					<UButton to="/signup" size="lg">Sign up</UButton>
					<UButton to="/login" size="lg" color="neutral" variant="outline">Log in</UButton>
					<span class="text-sm text-muted inline-flex items-center gap-1.5">Then press <UKbd value="meta" size="sm" variant="subtle" /><UKbd value="k" size="sm" variant="subtle" /></span>
				</div>
				<dl class="grid gap-4 sm:grid-cols-3 pt-4 border-t border-default">
					<div>
						<dt class="text-sm font-medium text-highlighted">The timer is an instrument</dt>
						<dd class="text-sm text-muted mt-1">A clock readout, the bucket code in its colour, and Stop, Switch and Split within reach.</dd>
					</div>
					<div>
						<dt class="text-sm font-medium text-highlighted">Gauges, not charts</dt>
						<dd class="text-sm text-muted mt-1">Each goal is a gauge with its minimum and maximum marked. Green on target, red over.</dd>
					</div>
					<div>
						<dt class="text-sm font-medium text-highlighted">Keyboard first</dt>
						<dd class="text-sm text-muted mt-1">One keypress opens the palette: start a bucket, jump to a page, create anything.</dd>
					</div>
				</dl>
			</div>

			<!-- A static mock of the running-timer instrument and two gauges. -->
			<figure class="flex flex-col gap-3 w-full max-w-sm mx-auto lg:ml-auto" aria-label="The running-timer instrument showing 2 hours 47 minutes in the Work bucket, and two goal gauges: Deep work at 2:47 of a 4:00 minimum, and Movement on target at 45 minutes.">
				<div class="relative overflow-hidden panel-raised" aria-hidden="true">
					<div class="absolute inset-x-0 top-0 h-0.5" style="background-color: #2563eb" />
					<div class="flex flex-col gap-2 p-4 pt-4.5">
						<div class="flex items-center justify-between text-xs text-muted">
							<span class="flex items-center gap-1.5"><span class="size-1.5 rounded-full bg-primary" />Running</span>
							<span class="readout">since 09:12</span>
						</div>
						<div class="readout text-5xl leading-none font-semibold text-highlighted">2:47:12</div>
						<div class="flex items-baseline gap-2">
							<span class="readout text-xl font-bold" style="color: #2563eb">WRK</span>
							<span class="text-sm text-default">Instrument panel layout</span>
						</div>
						<div class="flex gap-1">
							<span class="readout inline-flex items-center text-[11px] leading-none px-1.5 py-0.5 rounded-sm border" style="color: #0ea5e9; border-color: #0ea5e966">DEEP</span>
						</div>
						<div class="flex items-center gap-1.5 pt-1">
							<span class="inline-flex items-center gap-1.5 rounded-sm bg-error text-inverted text-xs font-medium px-2.5 py-1.5"><UIcon name="i-lucide-square" class="size-4" />Stop</span>
							<span class="inline-flex items-center gap-1.5 rounded-sm ring ring-accented text-xs font-medium px-2.5 py-1.5 text-default"><UIcon name="i-lucide-arrow-left-right" class="size-4" />Switch</span>
							<span class="inline-flex items-center rounded-sm text-xs px-2 py-1.5 text-muted"><UIcon name="i-lucide-ellipsis" class="size-4" /></span>
						</div>
					</div>
				</div>

				<div class="panel p-4 flex flex-col gap-4" aria-hidden="true">
					<div class="flex items-center gap-4">
						<CockpitRadialGauge :value="68" :size="96" :stroke="8" label="of goals" />
						<div class="flex flex-col gap-1.5">
							<div><div class="text-xs text-muted">Tracked</div><div class="readout text-xl font-semibold text-highlighted leading-tight">5:32:00</div></div>
							<div><div class="text-xs text-muted">Goals met</div><div class="readout text-base leading-tight">1<span class="text-muted">/2</span></div></div>
						</div>
					</div>
					<CockpitGoalGauge :goal="mockDeepWork" dense />
					<CockpitGoalGauge :goal="mockMovement" dense />
				</div>
			</figure>
		</section>
	</div>
</template>

<script setup lang="ts">
import type { dataGoalStatusType } from "~~/shared/types/dataGoalStatus.interface";

definePageMeta({
	middleware: "block-guest-route",
	layout: "auth"
});

// Static readings for the hero's instruments.
const mockDeepWork: dataGoalStatusType = {
	goalId: 0, name: "Deep work", code: "DEEP", color: "#2563eb",
	min: 4 * 3600, max: null, status: "incomplete", complete: false,
	duration: 2 * 3600 + 47 * 60 + 12, formattedDuration: "2:47:12",
	overrideId: null, overrideReason: null, goalAddedUpdated: false,
};
const mockMovement: dataGoalStatusType = {
	goalId: 0, name: "Movement", code: "MOVE", color: "#16a34a",
	min: 30 * 60, max: null, status: "complete", complete: true,
	duration: 45 * 60, formattedDuration: "45:00",
	overrideId: null, overrideReason: null, goalAddedUpdated: false,
};
</script>
