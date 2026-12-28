<template>
	<header class="border-b border-gray-200 dark:border-gray-800">
		<div class="w-full max-w-6xl mx-auto px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
			<NuxtLink
				to="/"
				class="text-2xl font-bold rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
				aria-label="TimeHex home"
			>
				<span class="text-primary">Time</span>Hex
			</NuxtLink>
			<nav aria-label="Site" class="flex items-center gap-1 sm:gap-2">
				<UButton v-if="marketingPages" to="/pricing" color="neutral" variant="ghost">Pricing</UButton>
				<UButton v-if="loggedIn" to="/dashboard">Dashboard</UButton>
				<template v-else>
					<UButton to="/login" color="neutral" variant="ghost">Log in</UButton>
					<UButton v-if="signupsOpen" to="/signup">Sign up</UButton>
				</template>
			</nav>
		</div>
	</header>
</template>

<script lang="ts" setup>
// The header of every page a visitor can read without an account: the landing
// and pricing pages (layouts/public.vue) and the legal pages (LegalPage.vue).
const { loggedIn } = useUserSession();
const signupsOpen = useSignupsOpen();
const marketingPages = useMarketingPages();
</script>
