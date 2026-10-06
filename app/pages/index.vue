<template>
	<div class="flex flex-1 flex-col">
		<header class="mx-auto flex h-14 w-full max-w-7xl items-center justify-between px-4 md:px-6">
			<BrandWordmark to="/" />
			<nav aria-label="Account" class="flex items-center gap-2">
				<UButton to="/login" color="neutral" variant="ghost" class="cursor-pointer">Log in</UButton>
				<UButton to="/signup" class="cursor-pointer">Sign up</UButton>
			</nav>
		</header>

		<main class="mx-auto grid w-full max-w-7xl flex-1 items-center gap-10 px-4 py-10 md:px-6 md:py-16 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:gap-16">
			<div class="max-w-xl">
				<h1 class="display text-3xl md:text-4xl font-semibold leading-[1.02] text-highlighted">Your day, as a timeline.</h1>
				<p class="mt-5 text-lg text-muted">
					Run one timer at a time and watch the day draw itself: every block in the colour of its bucket, the hours you meant to spend measured against the ones you did, and a month you can read in one glance.
				</p>
				<div class="mt-8 flex flex-wrap gap-3">
					<UButton to="/signup" size="lg" class="cursor-pointer">Sign up</UButton>
					<UButton to="/login" size="lg" color="neutral" variant="outline" class="cursor-pointer">Log in</UButton>
				</div>

				<dl class="mt-12 grid gap-6 sm:grid-cols-3">
					<div>
						<dt class="flex items-center gap-2 text-sm font-medium text-highlighted"><UIcon name="i-lucide-timer" class="size-4 text-primary" aria-hidden="true" />Timers</dt>
						<dd class="mt-1 text-sm text-muted">Start, switch, split or adjust. Nothing is lost between tasks.</dd>
					</div>
					<div>
						<dt class="flex items-center gap-2 text-sm font-medium text-highlighted"><UIcon name="i-lucide-target" class="size-4 text-primary" aria-hidden="true" />Goals</dt>
						<dd class="mt-1 text-sm text-muted">A daily range per bucket. Each day scores itself.</dd>
					</div>
					<div>
						<dt class="flex items-center gap-2 text-sm font-medium text-highlighted"><UIcon name="i-lucide-calendar-days" class="size-4 text-primary" aria-hidden="true" />Months</dt>
						<dd class="mt-1 text-sm text-muted">Every day's score on one calendar, plus where the hours went.</dd>
					</div>
				</dl>
			</div>

			<LandingTimelineMock />
		</main>
	</div>
</template>

<script setup lang="ts">
definePageMeta({
	middleware: "block-guest-route",
	layout: "auth"
});
</script>
