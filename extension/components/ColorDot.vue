<template>
	<span class="inline-block size-3 shrink-0 rounded-full" :style="{ backgroundColor: safeColor }" aria-hidden="true" />
</template>

<script setup lang="ts">
import { computed } from "vue";

const props = defineProps<{ color: string | null | undefined }>();

// Only a hex colour reaches the style attribute: the value is the account's data.
const safeColor = computed(() => (props.color != null && /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(props.color) ? props.color : "#a3a3a3"));
</script>
