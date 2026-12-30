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
      variant="ghost"
      size="lg"
      class="cursor-pointer"
      :icon="isDark ? 'i-lucide-moon' : 'i-lucide-sun'"
      :aria-label="`Switch to ${isDark ? 'light' : 'dark'} mode`"
      @click="() => { isDark = !isDark }"
    />

    <template #fallback>
      <div class="w-9 h-9" />
    </template>
  </ClientOnly>
</template>
