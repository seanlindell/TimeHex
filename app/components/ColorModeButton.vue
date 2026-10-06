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
      size="xs"
      color="neutral"
      variant="ghost"
      :icon="isDark ? 'i-lucide-sun' : 'i-lucide-moon'"
      :aria-label="isDark ? 'Switch to the daylight panel' : 'Switch to the dark panel'"
      @click="isDark = !isDark"
    />

    <template #fallback>
      <div class="size-7" />
    </template>
  </ClientOnly>
</template>
