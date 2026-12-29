<template>
	<header data-public-header class="not-short:sticky top-0 z-20 border-b border-default bg-default/92 backdrop-blur-md">
		<div class="w-full max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 py-3 flex items-center justify-between gap-2">
			<NuxtLink
				to="/"
				class="flex shrink-0 text-base sm:text-2xl rounded-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
				aria-label="TimeHex home"
			>
				<TimeHexLogo />
			</NuxtLink>
			<div class="flex items-center gap-0.5 sm:gap-1.5 shrink-0">
				<nav aria-label="Site" class="flex items-center gap-0.5 sm:gap-1.5">
					<UButton
						v-if="marketingPages"
						to="/pricing"
						color="neutral"
						variant="ghost"
						size="md"
						class="px-1.5 sm:px-3 text-xs sm:text-sm whitespace-nowrap"
					>
						Pricing
					</UButton>
					<UButton
						v-if="loggedIn"
						to="/dashboard"
						size="md"
						class="px-2.5 sm:px-3.5 text-xs sm:text-sm whitespace-nowrap"
					>
						Dashboard
					</UButton>
					<template v-else>
						<UButton
							to="/login"
							color="neutral"
							variant="ghost"
							size="md"
							class="px-1.5 sm:px-3 text-xs sm:text-sm whitespace-nowrap"
						>
							Log in
						</UButton>
						<UButton
							v-if="signupsOpen"
							to="/signup"
							size="md"
							class="px-2 sm:px-3.5 text-xs sm:text-sm whitespace-nowrap"
						>
							Sign up
						</UButton>
					</template>
				</nav>
				<ColorModeButton class="shrink-0" />
			</div>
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
