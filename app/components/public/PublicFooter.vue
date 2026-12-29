<template>
	<footer class="border-t border-default">
		<div class="w-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 flex flex-col md:flex-row items-center justify-between gap-x-8 gap-y-4">
			<p class="flex items-center gap-2.5 text-sm text-muted">
				<BrandMark class="w-5 h-5 text-primary shrink-0" />
				<span>TimeHex is operated by {{ legalDetails.operator }}.</span>
			</p>
			<LegalLinks />
		</div>
	</footer>
</template>
