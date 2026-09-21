<template>
	<div>
		<!-- Hero -->
		<section class="mx-auto max-w-6xl px-6 pt-20 pb-16 text-center">
			<h1 class="md:text-8xl text-6xl font-bold mb-4"><span class="text-emerald-500">Time</span>Hex</h1>
			<p class="text-2xl md:text-3xl font-semibold mb-6">{{ copy.hero.tagline }}</p>
			<p class="mx-auto max-w-2xl text-lg text-gray-600 dark:text-gray-300 mb-10">{{ copy.hero.lead }}</p>
			<div class="flex flex-col sm:flex-row gap-4 items-center justify-center">
				<UButton to="/signup" size="xl" class="font-bold px-8 rounded-full shadow-lg">{{ copy.hero.primaryCta }}</UButton>
				<UButton to="/pricing" size="xl" variant="outline" class="font-bold px-8 rounded-full">{{ copy.hero.secondaryCta }}</UButton>
			</div>
		</section>

		<!-- What it is and who it is for -->
		<section class="mx-auto max-w-3xl px-6 py-16">
			<h2 class="text-3xl font-bold mb-6">{{ copy.explanation.heading }}</h2>
			<p v-for="(paragraph, index) in copy.explanation.paragraphs" :key="index" class="text-lg text-gray-700 dark:text-gray-300 mb-4">
				{{ paragraph }}
			</p>
		</section>

		<!-- Screenshots -->
		<section class="bg-gray-50 dark:bg-gray-900 py-16">
			<div class="mx-auto max-w-6xl px-6">
				<h2 class="text-3xl font-bold mb-10 text-center">{{ copy.screenshots.heading }}</h2>
				<div class="grid gap-8 md:grid-cols-3">
					<MarketingScreenshotFrame v-for="shot in copy.screenshots.items" :key="shot.caption" :screenshot="shot" />
				</div>
			</div>
		</section>

		<!-- Features, goals first -->
		<section class="mx-auto max-w-6xl px-6 py-16">
			<h2 class="text-3xl font-bold mb-10 text-center">{{ copy.features.heading }}</h2>
			<div class="grid gap-8 sm:grid-cols-2 lg:grid-cols-3">
				<UCard v-for="feature in copy.features.items" :key="feature.title">
					<UIcon :name="feature.icon" size="40" class="text-emerald-500 mb-3" />
					<h3 class="text-xl font-semibold mb-2">{{ feature.title }}</h3>
					<p class="text-gray-600 dark:text-gray-300">{{ feature.description }}</p>
				</UCard>
			</div>
		</section>

		<!-- Self-hosting and data ownership -->
		<section class="bg-gray-50 dark:bg-gray-900 py-16">
			<div class="mx-auto max-w-3xl px-6 text-center">
				<h2 class="text-3xl font-bold mb-6">{{ copy.selfHosting.heading }}</h2>
				<p class="text-lg text-gray-700 dark:text-gray-300 mb-8">{{ copy.selfHosting.body }}</p>
				<UButton :to="marketingLinks.github" target="_blank" rel="noopener" variant="outline" size="lg" trailing-icon="heroicons:arrow-top-right-on-square">
					{{ copy.selfHosting.cta }}
				</UButton>
			</div>
		</section>

		<!-- Pricing teaser -->
		<section class="mx-auto max-w-3xl px-6 py-16 text-center">
			<h2 class="text-3xl font-bold mb-4">{{ copy.pricingTeaser.heading }}</h2>
			<p class="text-5xl font-bold mb-2">
				${{ hostedPlan.priceUsd }}<span class="text-xl font-normal text-gray-600 dark:text-gray-400">/{{ hostedPlan.period }}</span>
			</p>
			<p class="text-lg text-gray-700 dark:text-gray-300 mb-8">{{ copy.pricingTeaser.body }}</p>
			<UButton to="/pricing" variant="outline" size="lg">{{ copy.pricingTeaser.cta }}</UButton>
		</section>

		<!-- Closing call to action -->
		<section class="bg-emerald-500 text-white py-16">
			<div class="mx-auto max-w-3xl px-6 text-center">
				<h2 class="text-3xl font-bold mb-6">{{ copy.closing.heading }}</h2>
				<UButton to="/signup" size="xl" color="neutral" variant="solid" class="font-bold px-8 rounded-full">{{ copy.closing.cta }}</UButton>
			</div>
		</section>
	</div>
</template>

<script setup lang="ts">
import { hostedPlan, landingCopy as copy, marketingLinks } from "~/utils/marketingCopy";

definePageMeta({
	middleware: "block-guest-route",
	layout: "marketing",
});

useSeoMeta({
	title: "TimeHex",
	// TODO copy: the search-result description, under 160 characters.
	description: copy.hero.tagline,
});
</script>
