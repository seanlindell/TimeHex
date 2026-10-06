<template>
	<div class="surface overflow-hidden" role="img" aria-label="A day in TimeHex: a vertical timeline of coloured blocks, a line marking now, and a running timer in the dock below.">
		<div class="flex items-center justify-between border-b border-default px-4 py-3">
			<span class="text-sm font-medium text-muted">Timeline · 5 entries</span>
			<span class="text-sm tabular-nums text-muted">6h 10m tracked</span>
		</div>

		<div class="relative h-[26rem]" aria-hidden="true">
			<div v-for="mark in marks" :key="mark.label" class="absolute inset-x-0 border-t border-muted" :style="{ top: `${mark.top}%` }">
				<span class="absolute left-0 -top-2.5 w-14 bg-default pr-2 text-right text-xs leading-5 tabular-nums text-muted">{{ mark.label }}</span>
			</div>

			<div class="absolute inset-y-0 left-16 right-3">
				<div
					v-for="block in blocks"
					:key="block.code + block.top"
					class="absolute overflow-hidden rounded-md border-l-[3px] px-2 py-0.5 text-xs leading-4 text-highlighted"
					:style="{ top: `${block.top}%`, height: `${block.height}%`, left: block.left, width: block.width, borderLeftColor: block.color, backgroundColor: `color-mix(in oklab, ${block.color} var(--block-tint), var(--ui-bg))` }"
				>
					<span class="flex items-baseline gap-1.5 whitespace-nowrap">
						<span class="font-semibold" :style="{ color: block.color }">{{ block.code }}</span>
						<span class="min-w-0 flex-1 truncate">{{ block.title }}</span>
						<span class="tabular-nums text-muted">{{ block.duration }}</span>
					</span>
					<span v-if="block.height > 9" class="flex items-center gap-2 whitespace-nowrap text-muted">
						<span class="tabular-nums">{{ block.time }}</span>
					</span>
				</div>

				<div class="absolute inset-x-0 z-10" :style="{ top: '78%' }">
					<div class="h-0.5 bg-now" />
					<span class="absolute -left-16 -top-2.5 w-14 bg-default pr-2 text-right text-xs font-semibold leading-5 tabular-nums text-now-ink">3:12 PM</span>
					<span class="absolute -left-1 -top-[3px] size-2 rounded-full bg-now" />
				</div>
			</div>
		</div>

		<div class="flex items-center gap-3 border-t border-default bg-default px-4 py-3" aria-hidden="true">
			<span class="size-3 shrink-0 rounded-[3px]" style="background-color: #2563eb" />
			<span class="display text-base font-semibold" style="color: #2563eb">WRK</span>
			<span class="min-w-0 flex-1 truncate text-sm font-medium text-highlighted">Writing the quarterly review</span>
			<span class="display text-lg font-semibold tabular-nums text-highlighted">0:42:18</span>
			<span class="hidden sm:inline-flex rounded-md border border-default px-2 py-1 text-xs font-medium text-highlighted">Stop</span>
		</div>
	</div>
</template>

<script setup lang="ts">
// A static picture of the Today page for the landing hero: the same markup
// the real timeline uses, with made-up entries in made-up bucket colours.
const marks = [
	{ label: "8 AM", top: 8 },
	{ label: "10 AM", top: 28 },
	{ label: "12 PM", top: 48 },
	{ label: "2 PM", top: 68 },
	{ label: "4 PM", top: 88 },
];

const blocks = [
	{ code: "EXR", title: "Morning run", duration: "45m", time: "7:00 – 7:45 AM", color: "#16a34a", top: 0.5, height: 7, left: "0", width: "100%" },
	{ code: "WRK", title: "Focus block", duration: "2h 30m", time: "9:00 – 11:30 AM", color: "#2563eb", top: 18, height: 25, left: "0", width: "100%" },
	{ code: "WRK", title: "Standup and review", duration: "1h", time: "12:30 – 1:30 PM", color: "#2563eb", top: 53, height: 10, left: "0", width: "calc(50% - 3px)" },
	{ code: "SOC", title: "Lunch with Ana", duration: "1h", time: "12:30 – 1:30 PM", color: "#db2777", top: 53, height: 10, left: "calc(50% + 3px)", width: "calc(50% - 3px)" },
	{ code: "RDG", title: "Reading", duration: "40m", time: "2:00 – 2:40 PM", color: "#9333ea", top: 68, height: 6.5, left: "0", width: "100%" },
];
</script>
