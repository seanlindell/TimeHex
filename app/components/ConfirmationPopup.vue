<template>
    <UModal v-model:open="open" :title="props.title" :description="props.body">
    <slot />

    <template #footer="{close}">
        <div class="flex flex-col gap-2">
            <div class="flex justify-end gap-6">
                <UButton size="xl" class="cursor-pointer" variant="outline" color="error" @click="() => { props.onConfirm(); close(); }">Yes</UButton>
                <UButton size="xl" class="cursor-pointer" variant="outline" color="neutral" @click="close">No</UButton>
            </div>
        </div>
    </template>
  </UModal>
</template>

<script setup lang="ts">

const props = defineProps<{
    title: string,
    body: string
    onConfirm: () => void
}>();

const open = defineModel<boolean>("open", { default: false });

</script>