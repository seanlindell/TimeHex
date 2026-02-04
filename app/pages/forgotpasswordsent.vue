<template>
    <div class="flex min-h-full flex-col justify-center px-6 py-12 lg:px-8">
		<div class="text-center">
			<h1 class="md:text-8xl text-6xl font-bold mb-4"><span class="text-emerald-500">Time</span>Hex</h1>
    	</div>
		<div class="mt-10 sm:mx-auto sm:w-full sm:max-w-md">
			<UCard>
				<div class="flex justify-center gap-3 mt-3">
					<UIcon name="mingcute:user-security-line" size="48" />
				</div>
				<div class="mb-8">
					<div class="text-4xl font-bold text-center">Password Reset</div>
					<div class="text-4xl font-bold text-center">Email Sent</div>
				</div>
				<div class="flex flex-col gap-2">
					<div class="text-center">
						<ULink class="text-xl mb-8 text-center max-w-2xl" href="/login">
							Click here to login
						</ULink>
					</div>
				</div>
			</UCard>
		</div>
	</div>
</template>

<script setup lang="ts">

definePageMeta({
	layout: "auth"
});

</script>