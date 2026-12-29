<template>
    <UModal v-model:open="open" :title="props.title" :description="props.body">
    <slot />

    <template #footer="{close}">
        <div class="flex w-full flex-wrap justify-end gap-3">
            <UButton size="xl" color="neutral" variant="outline" @click="close">Cancel</UButton>
            <UButton size="xl" :color="props.confirmColor" @click="() => { props.onConfirm(); close(); }">{{ props.confirmLabel }}</UButton>
        </div>
    </template>
  </UModal>
</template>

<script setup lang="ts">

const props = withDefaults(defineProps<{
    title: string,
    body: string
    /** What the button does, in the words of the button that opened the dialog. */
    confirmLabel?: string,
    confirmColor?: "error" | "primary",
    onConfirm: () => void
}>(), { confirmLabel: "Delete", confirmColor: "error" });

const open = defineModel<boolean>("open", { default: false });

</script>
