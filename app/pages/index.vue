<template>
	<div class="min-h-screen flex flex-col items-center justify-center p-4">
    <h1 class="text-8xl font-bold mb-4"><span class="text-emerald-500">Time</span>Hex</h1>
    <p class="text-xl mb-8 text-center max-w-2xl">
      Take back your time.
    </p>
	<div class="flex flex-col gap-4 items-center justify-center">
		<UButton
		class="font-bold py-3 px-8 rounded-full shadow-lg transition duration-300 ease-in-out transform hover:scale-105"
		to="/dashboard"
		>
			Go To Dashboard
		</UButton>
    	<UButton
		class="font-bold py-3 px-8 rounded-full shadow-lg transition duration-300 ease-in-out transform hover:scale-105"
		to="/signup"
		>
			Sign Up
		</UButton>
	</div>
  </div>
</template>

<script setup lang="ts">
definePageMeta({
	//middleware: "block-guest-route",
	layout: "auth"
});
</script>
