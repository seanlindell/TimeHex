<template>
	<main class="w-full flex h-full">
		<MainSidebar />
		<div class="flex-1 h-full pl-0 md:pl-[200px] pb-10">
			<MainHeader />
			<slot />
		</div>
	</main>
</template>

<script lang="ts" setup></script>

<style>

</style>
