<template>
	<CurrentFlow :shortcut="false" />
</template>

<script setup lang="ts">
import CurrentFlow from "~/components/CurrentFlow.vue";
import type { DashboardWidgetConfig } from "~~/shared/widgets/config";

// The status panel already owns the ⌘S shortcut; a second copy must not.
defineProps<{ config: DashboardWidgetConfig | null }>();
</script>
