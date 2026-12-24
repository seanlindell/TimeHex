<template>
    <component :is="destination ? 'a' : 'span'" :href="destination ?? undefined">
        <button block class="apple-signin-button" type="button" @click="onClick">
            <span class="apple-signin-icon">
                <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor" style="display: block;">
                    <path d="M12.152 6.896c-.948 0-2.415-1.078-3.96-1.04-2.04.027-3.91 1.183-4.961 3.014-2.117 3.675-.546 9.103 1.519 12.09 1.013 1.454 2.208 3.09 3.792 3.039 1.52-.065 2.09-.987 3.935-.987 1.831 0 2.35.987 3.96.948 1.637-.026 2.676-1.48 3.676-2.948 1.156-1.688 1.636-3.325 1.662-3.415-.039-.013-3.182-1.221-3.22-4.857-.026-3.04 2.48-4.494 2.597-4.559-1.429-2.09-3.623-2.324-4.39-2.376-2-.156-3.675 1.09-4.61 1.09zM15.53 3.83c.843-1.012 1.4-2.427 1.245-3.83-1.207.052-2.662.805-3.532 1.818-.78.896-1.454 2.338-1.273 3.714 1.338.104 2.715-.688 3.559-1.701" />
                </svg>
            </span>
            <span class="apple-signin-text">{{ buttonText }}</span>
        </button>
    </component>
</template>

<script setup lang="ts">
import { withAppBaseUrl } from "~~/shared/utils/appUrl";

const props = defineProps<{
    buttonText: string,
    // Defaults to the web OAuth sign-in entry point (which clears any abandoned
    // link cookies before redirecting to /api/auth/appleweb); pass another URL
    // (e.g. /api/auth/applelink) or null to render a plain button that emits
    // `click` instead.
    linkUrl?: string | null
}>();

const baseUrl = useRuntimeConfig().app.baseURL;
const signupUrl = useSignupTimezoneUrl("/api/auth/applestart");
const destination = computed(() => {
    const raw = props.linkUrl === undefined ? signupUrl.value : props.linkUrl;
    return raw ? withAppBaseUrl(raw, baseUrl) : null;
});

const emit = defineEmits<{ click: [] }>();

function onClick() {
    if (!destination.value) {
        emit("click");
    }
}

</script>

<style scoped>

/* Apple's sign-in button design: black with white text in both themes. */
.apple-signin-button {
  align-items: center;
  background-color: #000000;
  border: 1px solid #000000;
  border-radius: 4px;
  box-sizing: border-box;
  color: #ffffff;
  cursor: pointer;
  display: inline-flex;
  flex-direction: row;
  font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, arial, sans-serif;
  font-size: 14px;
  font-weight: 500;
  height: 40px;
  letter-spacing: 0.25px;
  max-width: 400px;
  min-width: min-content;
  outline: none;
  padding: 0 12px;
  text-align: center;
  transition: background-color .218s;
  vertical-align: middle;
  white-space: nowrap;
}

.dark .apple-signin-button {
  border-color: #747775;
}

.apple-signin-button:hover {
  background-color: #1f1f1f;
}

.apple-signin-icon {
  height: 20px;
  margin-right: 10px;
  min-width: 20px;
  width: 20px;
}

.apple-signin-text {
  flex-grow: 1;
  overflow: hidden;
  text-overflow: ellipsis;
}

</style>
