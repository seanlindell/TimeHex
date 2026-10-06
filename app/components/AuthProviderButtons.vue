<template>
	<div v-if="providers.Google || providers.Apple" class="flex flex-col gap-3">
		<div class="flex items-center gap-3 text-xs text-muted" aria-hidden="true">
			<span class="h-px flex-1 bg-accented" />
			or
			<span class="h-px flex-1 bg-accented" />
		</div>
		<div v-if="providers.Google" class="flex justify-center">
			<GoogleSignupButton :button-text="googleText" />
		</div>
		<div v-if="providers.Apple" class="flex justify-center">
			<AppleSignupButton :button-text="appleText" />
		</div>
	</div>
</template>

<script setup lang="ts">
// The third-party sign-in buttons, shown only when this instance has the
// integration behind them configured.
defineProps<{
	googleText: string;
	appleText: string;
}>();

const { providers } = useAuthProviders();
</script>
