<template>
	<div class="min-h-screen flex flex-col">
		<header class="border-b border-gray-200 dark:border-gray-700">
			<nav class="mx-auto max-w-6xl flex items-center justify-between px-6 py-4" aria-label="Main">
				<NuxtLink to="/" class="text-2xl font-extrabold"><span class="text-emerald-500">Time</span>Hex</NuxtLink>
				<div class="flex items-center gap-2 sm:gap-4">
					<ULink to="/pricing" class="px-2 py-1">Pricing</ULink>
					<ULink :to="marketingLinks.github" target="_blank" rel="noopener" class="hidden sm:inline px-2 py-1">GitHub</ULink>
					<UButton to="/login" variant="ghost">Login</UButton>
					<UButton to="/signup">Sign Up</UButton>
				</div>
			</nav>
		</header>

		<main class="flex-1">
			<slot />
		</main>

		<footer class="border-t border-gray-200 dark:border-gray-700">
			<div class="mx-auto max-w-6xl flex flex-col sm:flex-row items-center justify-between gap-4 px-6 py-8 text-sm text-gray-600 dark:text-gray-400">
				<div>&copy; {{ new Date().getFullYear() }} TimeHex</div>
				<nav class="flex flex-wrap justify-center gap-x-6 gap-y-2" aria-label="Legal">
					<ULink :to="marketingLinks.terms">Terms</ULink>
					<ULink :to="marketingLinks.privacy">Privacy</ULink>
					<ULink :to="marketingLinks.refund">Refund policy</ULink>
					<ULink :to="marketingLinks.contact">Contact</ULink>
					<ULink :to="marketingLinks.github" target="_blank" rel="noopener">GitHub</ULink>
				</nav>
			</div>
		</footer>
	</div>
</template>

<script lang="ts" setup>
import { marketingLinks } from "~/utils/marketingCopy";
</script>
