<script setup lang="ts">
const colorMode = useColorMode()

const isDark = computed({
  get() {
    return colorMode.value === 'dark'
  },
  set(_isDark) {
    colorMode.preference = _isDark ? 'dark' : 'light'
  }
})
</script>

<template>
  <ClientOnly v-if="!colorMode?.forced">
    <UButton
      color="neutral"
      variant="outline"
      :icon="isDark ? 'i-lucide-moon' : 'i-lucide-sun'"
      :aria-label="`Switch to ${isDark ? 'light' : 'dark'} mode`"
      class="cursor-pointer"
      @click="isDark = !isDark"
    />

    <template #fallback>
      <div class="size-8" />
    </template>
  </ClientOnly>
</template>
