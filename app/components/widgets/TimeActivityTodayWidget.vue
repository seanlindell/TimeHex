<template>
	<!-- The widget's own title already says what this is, so the list goes untitled. -->
	<EntryList heading="" />
</template>

<script setup lang="ts">
import EntryList from "~/components/EntryList.vue";
import type { DashboardWidgetConfig } from "~~/shared/widgets/config";

// Accept (and ignore) the shared config prop so the grid can pass it uniformly.
defineProps<{ config: DashboardWidgetConfig | null }>();
</script>
