<template>
	<div class="min-h-screen flex flex-col items-center bg-(--th-shell) px-4 pt-[clamp(2rem,10vh,6.5rem)] pb-12">
		<NuxtLink
			to="/"
			aria-label="TimeHex home"
			class="flex text-2xl sm:text-3xl mb-7 rounded-lg focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-primary"
		>
			<TimeHexLogo />
		</NuxtLink>

		<div class="panel w-full max-w-md overflow-hidden shadow-sm">
			<div class="p-6 sm:p-8">
				<h1 class="display text-2xl sm:text-3xl text-highlighted">{{ title }}</h1>
				<p v-if="description" class="mt-2 text-sm text-muted leading-relaxed">{{ description }}</p>
				<div class="mt-6">
					<slot />
				</div>
			</div>
			<div
				v-if="$slots.footer"
				class="px-6 sm:px-8 py-4 bg-(--th-shell)/60 border-t border-default text-center text-sm space-y-2"
			>
				<slot name="footer" />
			</div>
		</div>
	</div>
</template>

<script setup lang="ts">
// The shared branded frame for every sign-in, email-action, and extension-connect page.
// The task title is always the page's h1, never the logo (O11).
defineProps<{ title: string; description?: string }>();
</script>
