<template>
	<div class="min-h-screen flex flex-col">
		<PublicHeader />
		<main class="flex-1">
			<slot />
		</main>
		<PublicFooter />
	</div>
</template>
