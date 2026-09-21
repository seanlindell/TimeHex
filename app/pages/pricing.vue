<template>
	<div class="mx-auto max-w-6xl px-6 py-16">
		<div class="text-center mb-12">
			<h1 class="text-5xl font-bold mb-4">{{ copy.heading }}</h1>
			<p class="mx-auto max-w-2xl text-lg text-gray-600 dark:text-gray-300">{{ copy.intro }}</p>
		</div>

		<div class="grid gap-8 md:grid-cols-2 max-w-4xl mx-auto">
			<!-- Hosted plan -->
			<UCard class="ring-2 ring-emerald-500">
				<div class="flex flex-col h-full">
					<div class="flex items-center justify-between mb-2">
						<h2 class="text-2xl font-bold">{{ copy.hosted.name }}</h2>
						<UBadge color="primary" variant="subtle">Recommended</UBadge>
					</div>
					<p class="text-gray-600 dark:text-gray-300 mb-6">{{ copy.hosted.summary }}</p>
					<p class="text-5xl font-bold mb-1">
						${{ hostedPlan.priceUsd }}<span class="text-xl font-normal text-gray-600 dark:text-gray-400">/{{ hostedPlan.period }}</span>
					</p>
					<p class="text-sm text-gray-600 dark:text-gray-400 mb-6">{{ hostedPlan.refundDays }}-day {{ copy.hosted.guaranteeLabel }}</p>
					<ul class="space-y-2 mb-8 flex-1">
						<li v-for="(item, index) in copy.hosted.includes" :key="index" class="flex gap-2">
							<UIcon name="heroicons:check" size="20" class="shrink-0 mt-0.5 text-emerald-500" />
							<span>{{ item }}</span>
						</li>
					</ul>
					<UButton to="/signup" size="xl" block class="font-bold">{{ copy.hosted.cta }}</UButton>
				</div>
			</UCard>

			<!-- Self-hosted -->
			<UCard>
				<div class="flex flex-col h-full">
					<h2 class="text-2xl font-bold mb-2">{{ copy.selfHosted.name }}</h2>
					<p class="text-gray-600 dark:text-gray-300 mb-6">{{ copy.selfHosted.summary }}</p>
					<p class="text-5xl font-bold mb-1">{{ copy.selfHosted.priceLabel }}</p>
					<p class="text-sm text-gray-600 dark:text-gray-400 mb-6">Open source, Apache-2.0</p>
					<ul class="space-y-2 mb-8 flex-1">
						<li v-for="(item, index) in copy.selfHosted.includes" :key="index" class="flex gap-2">
							<UIcon name="heroicons:check" size="20" class="shrink-0 mt-0.5 text-emerald-500" />
							<span>{{ item }}</span>
						</li>
					</ul>
					<UButton :to="marketingLinks.github" target="_blank" rel="noopener" size="xl" block variant="outline" class="font-bold" trailing-icon="heroicons:arrow-top-right-on-square">
						{{ copy.selfHosted.cta }}
					</UButton>
				</div>
			</UCard>
		</div>

		<!-- FAQ -->
		<section class="max-w-3xl mx-auto mt-20">
			<h2 class="text-3xl font-bold mb-8 text-center">Questions</h2>
			<dl class="space-y-8">
				<div v-for="(faq, index) in copy.faq" :key="index">
					<dt class="text-xl font-semibold mb-2">{{ faq.question }}</dt>
					<dd class="text-gray-700 dark:text-gray-300">{{ faq.answer }}</dd>
				</div>
			</dl>
		</section>
	</div>
</template>

<script setup lang="ts">
import { hostedPlan, marketingLinks, pricingCopy as copy } from "~/utils/marketingCopy";

// Public and readable while signed in too: a paying user may want to reread it.
definePageMeta({
	layout: "marketing",
});

useSeoMeta({
	title: "Pricing - TimeHex",
	// TODO copy: the search-result description, under 160 characters.
	description: copy.intro,
});
</script>
