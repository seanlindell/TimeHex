<template>
    <div>
        <div v-if="isDark">
            <DarkGoogleSignupButton :button-text="buttonText" :link-url="linkUrl" />
        </div>
        <div v-else>
            <LightGoogleSignupButton :button-text="buttonText" :link-url="linkUrl" />
        </div>
    </div>
</template>

<script setup lang="ts">

withDefaults(defineProps<{
    buttonText: string,
    linkUrl?: string
}>(), {
    linkUrl: undefined
});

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
