<template>
    <UModal v-model:open="open" :title="props.title" :description="props.body">
    <slot />

    <template #footer="{close}">
        <div class="flex w-full justify-end gap-3">
            <UButton class="cursor-pointer" variant="ghost" color="neutral" @click="close">Cancel</UButton>
            <UButton class="cursor-pointer" color="error" @click="() => { props.onConfirm(); close(); }">Confirm</UButton>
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

const open = ref(false);

</script>