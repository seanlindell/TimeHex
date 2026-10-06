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
    <UTooltip :text="isDark ? 'Light mode' : 'Dark mode'" :content="{ side: 'right' }" :delay-duration="200">
      <button
        type="button"
        class="flex size-11 items-center justify-center rounded-full text-muted cursor-pointer hover:bg-accented hover:text-default transition-colors motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
        :aria-label="`Switch to ${isDark ? 'light' : 'dark'} mode`"
        @click="isDark = !isDark"
      >
        <UIcon :name="isDark ? 'i-lucide-moon' : 'i-lucide-sun'" class="size-6" aria-hidden="true" />
      </button>
    </UTooltip>

    <template #fallback>
      <div class="size-11" />
    </template>
  </ClientOnly>
</template>
