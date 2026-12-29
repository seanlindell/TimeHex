<template>
	<!-- One bucket, goal or tag in its list: the outlined block in its own colour, code first. -->
	<NuxtLink
		:to="to"
		:aria-label="label"
		class="edge @container group relative flex flex-col justify-between gap-4 sm:gap-6 h-full min-h-28 sm:min-h-36 min-w-0 p-4 rounded-2xl border-4 border-solid ring ring-default transition-transform motion-reduce:transition-none hover:-translate-y-0.5 motion-reduce:hover:translate-y-0 focus-visible:outline-2 focus-visible:outline-offset-3 focus-visible:outline-primary"
		:style="{ '--ink': color, backgroundColor: `color-mix(in oklab, ${color} var(--th-tint), var(--ui-bg))` }"
	>
		<div class="flex items-start justify-between gap-2 min-w-0">
			<div class="code ink text-[clamp(1.125rem,17cqi,2.25rem)] wrap-anywhere min-w-0" :style="{ '--ink': color }">{{ code }}</div>
			<slot />
		</div>
		<!-- A real space, so the text reads "CODE Name" like the aria-label (WCAG 2.5.3, axe label-content-name-mismatch). A flex column does not render it. -->
		{{ " " }}
		<div class="wrap-anywhere">
			<div class="font-semibold text-highlighted sm:text-lg leading-tight">{{ name }}</div>
			<template v-if="detail">{{ " " }}<div class="mt-1.5 text-sm font-semibold text-toned tabular-nums">{{ detail }}</div></template>
		</div>
	</NuxtLink>
</template>

<script setup lang="ts">
defineProps<{ to: string; label: string; code: string; name: string; color: string; detail?: string }>();
</script>
