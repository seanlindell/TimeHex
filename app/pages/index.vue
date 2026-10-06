<template>
	<div class="min-h-dvh bg-default text-default flex flex-col">
		<header class="mx-auto w-full max-w-6xl px-5 md:px-10 py-5 flex items-center justify-between">
			<div class="flex items-center gap-2.5">
				<span class="flex size-10 items-center justify-center rounded-full paint-brand" aria-hidden="true"><UIcon name="i-lucide-hexagon" class="size-5" /></span>
				<span class="text-xl font-semibold tracking-tight text-highlighted">TimeHex</span>
			</div>
			<nav aria-label="Account" class="flex items-center gap-2">
				<UButton to="/login" color="neutral" variant="ghost" size="lg">Log in</UButton>
				<UButton to="/signup" size="lg">Sign up</UButton>
			</nav>
		</header>

		<section class="mx-auto w-full max-w-6xl px-5 md:px-10 py-8 md:py-16 grid lg:grid-cols-2 gap-10 lg:gap-16 items-center flex-1">
			<div class="max-w-xl">
				<h1 class="text-5xl md:text-6xl font-semibold tracking-tight text-highlighted leading-[1.05]">Tap to track.</h1>
				<p class="mt-5 text-lg md:text-xl text-muted leading-relaxed">
					Give every kind of time a bucket and a colour. Tap a tile to start the clock, tap another to switch, and watch your day fill up against the goals you set.
				</p>
				<div class="mt-8 flex flex-wrap items-center gap-3">
					<UButton to="/signup" size="xl" icon="i-lucide-play">Sign up</UButton>
					<UButton to="/login" size="xl" color="neutral" variant="outline">Log in</UButton>
				</div>
			</div>

			<!-- A static mock of the Home grid; decorative, the copy beside it says what it shows. -->
			<div class="grid grid-cols-3 gap-3 md:gap-4 w-full max-w-xl mx-auto" aria-hidden="true">
				<div class="col-span-2 row-span-2 flex flex-col rounded-tile shadow-tile p-5 md:p-6" :style="{ backgroundColor: mock.running.color, color: textColorOn(mock.running.color) }">
					<div class="flex items-center gap-2">
						<span class="size-2.5 rounded-full" :style="{ backgroundColor: textColorOn(mock.running.color) }" />
						<span class="text-xs font-medium opacity-80">Running</span>
					</div>
					<div class="mt-1 text-2xl md:text-3xl font-semibold tracking-tight">{{ mock.running.name }}</div>
					<div class="mt-5 md:mt-7 text-5xl md:text-6xl font-semibold tracking-tight tabular leading-none">1:24:07</div>
					<div class="mt-3 text-sm md:text-base font-medium opacity-90">{{ mock.running.description }}</div>
					<div class="mt-auto pt-5 flex items-center gap-3">
						<span class="inline-flex h-10 items-center gap-2 rounded-full paint-rose px-4 text-sm font-medium"><UIcon name="i-lucide-square" class="size-4" />Stop</span>
						<span class="inline-flex h-10 items-center gap-2 rounded-full px-4 text-sm font-medium" :style="{ backgroundColor: textColorOn(mock.running.color) === '#ffffff' ? 'rgb(255 255 255 / 0.18)' : 'rgb(11 21 17 / 0.1)' }"><UIcon name="i-lucide-square-pen" class="size-4" />Adjust</span>
					</div>
				</div>
				<div
					v-for="tile in mock.tiles"
					:key="tile.code"
					class="flex min-h-28 md:min-h-32 flex-col justify-between rounded-tile p-4"
					:style="{ backgroundColor: tile.color, color: textColorOn(tile.color) }"
				>
					<span class="text-2xl md:text-3xl font-semibold tracking-tight leading-none">{{ tile.code }}</span>
					<span class="text-sm font-medium opacity-90">{{ tile.name }}</span>
				</div>
			</div>
		</section>

		<section class="mx-auto w-full max-w-6xl px-5 md:px-10 pb-10 md:pb-14" aria-label="What TimeHex does">
			<ul class="grid sm:grid-cols-3 gap-6 md:gap-10 text-sm border-t border-default pt-8">
				<li class="flex flex-col gap-1.5">
					<UIcon name="i-lucide-grid-2x2" class="size-6 text-primary" aria-hidden="true" />
					<span class="font-semibold text-highlighted">One tap</span>
					<span class="text-muted">Start and switch from a grid of tiles, on a phone or a desk.</span>
				</li>
				<li class="flex flex-col gap-1.5">
					<UIcon name="i-lucide-target" class="size-6 text-primary" aria-hidden="true" />
					<span class="font-semibold text-highlighted">Daily goals</span>
					<span class="text-muted">Minimums and limits per bucket, filling up as the day goes.</span>
				</li>
				<li class="flex flex-col gap-1.5">
					<UIcon name="i-lucide-calendar-days" class="size-6 text-primary" aria-hidden="true" />
					<span class="font-semibold text-highlighted">A month at a glance</span>
					<span class="text-muted">Every day tinted by how much of its goals it met.</span>
				</li>
			</ul>
		</section>

		<footer class="mx-auto w-full max-w-6xl px-5 md:px-10 py-6 text-xs text-muted">
			TimeHex · personal time tracking
		</footer>
	</div>
</template>

<script setup lang="ts">
definePageMeta({
	middleware: "block-guest-route",
	layout: "auth"
});

const mock = {
	running: { name: "Deep work", color: "#2563eb", description: "Drafting the quarterly plan" },
	tiles: [
		{ code: "RDG", name: "Reading", color: "#9333ea" },
		{ code: "EXR", name: "Exercise", color: "#16a34a" },
		{ code: "CHR", name: "Chores", color: "#ca8a04" },
		{ code: "SOC", name: "Social", color: "#db2777" },
		{ code: "DWN", name: "Downtime", color: "#64748b" },
	],
};
</script>
