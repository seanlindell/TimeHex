<template>
	<CurrentFlow />
</template>

<script setup lang="ts">
import CurrentFlow from "~/components/CurrentFlow.vue";
import type { DashboardWidgetConfig } from "~~/shared/widgets/config";

defineProps<{ config: DashboardWidgetConfig | null }>();
</script>
