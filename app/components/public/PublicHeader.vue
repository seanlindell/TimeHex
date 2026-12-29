<template>
	<header>
		<div class="w-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
			<NuxtLink
				to="/"
				class="flex text-xl sm:text-2xl rounded-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
				aria-label="TimeHex home"
			>
				<TimeHexLogo />
			</NuxtLink>
			<nav aria-label="Site" class="flex items-center gap-0.5 sm:gap-2">
				<UButton v-if="marketingPages" to="/pricing" color="neutral" variant="ghost" size="lg" class="px-2 sm:px-3">Pricing</UButton>
				<UButton v-if="loggedIn" to="/dashboard" size="lg">Dashboard</UButton>
				<template v-else>
					<UButton to="/login" color="neutral" variant="ghost" size="lg" class="px-2 sm:px-3">Log in</UButton>
					<UButton v-if="signupsOpen" to="/signup" size="lg">Sign up</UButton>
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
