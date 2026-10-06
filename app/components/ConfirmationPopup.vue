<template>
	<UModal v-model:open="open" :title="props.title" :description="props.body">
		<slot />

		<template #footer="{ close }">
			<div class="flex w-full justify-end gap-3">
				<UButton size="lg" variant="outline" color="neutral" @click="close">Cancel</UButton>
				<UButton size="lg" :color="props.tone === 'neutral' ? 'primary' : 'error'" @click="() => { props.onConfirm(); close(); }">{{ props.confirmLabel }}</UButton>
			</div>
		</template>
	</UModal>
</template>

<script setup lang="ts">
// Asks before an action that is hard to take back. The slot is the control
// that opens it; `tone` is "danger" (the default, a rose confirm button) or
// "neutral" for something reversible such as restoring a bucket.
const props = withDefaults(defineProps<{
	title: string;
	body: string;
	onConfirm: () => void;
	confirmLabel?: string;
	tone?: "danger" | "neutral";
}>(), { confirmLabel: "Yes, do it", tone: "danger" });

const open = ref(false);
</script>
