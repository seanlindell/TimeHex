<template>
    <div>
        <div v-if="isDark">
            <DarkGoogleSignupButton :button-text="buttonText" :link-url="linkUrl === undefined ? signupUrl : linkUrl" @click="emit('click')" />
        </div>
        <div v-else>
            <LightGoogleSignupButton :button-text="buttonText" :link-url="linkUrl === undefined ? signupUrl : linkUrl" @click="emit('click')" />
        </div>
    </div>
</template>

<script setup lang="ts">

withDefaults(defineProps<{
    buttonText: string,
    linkUrl?: string | null
}>(), {
    linkUrl: undefined
});

const emit = defineEmits<{ click: [] }>();
const signupUrl = useSignupTimezoneUrl("/api/auth/googlestart");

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
