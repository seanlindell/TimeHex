<template>
	<footer class="border-t border-default bg-default">
		<div class="w-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 flex flex-col md:flex-row items-center justify-between gap-x-8 gap-y-4">
			<div class="flex flex-wrap items-center justify-center gap-x-4 gap-y-2 text-sm text-muted">
				<TimeHexLogo class="text-lg" />
				<p>TimeHex is operated by {{ legalDetails.operator }}.</p>
			</div>
			<LegalLinks :app-view="appView" />
		</div>
	</footer>
</template>

<script lang="ts" setup>
defineProps<{
	/** Keeps legal links in the app view (`?app=1`, #401) when shown inside LegalPage. */
	appView?: boolean;
}>();
</script>
