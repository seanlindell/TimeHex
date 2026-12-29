<template>
	<!-- One goal on a phone's calendar: full when met, hollow when missed, half full while the day is still running. -->
	<i
		class="inline-block w-1.5 h-1.5 shrink-0 rounded-full border ring-[0.5px] ring-accented"
		:style="{ borderColor: color, background: mark === '✅' ? color : mark === '—' ? `linear-gradient(to top, ${color} 50%, transparent 50%)` : 'transparent' }"
	/>
</template>

<script setup lang="ts">
defineProps<{ color: string; mark: "✅" | "❌" | "—" }>();
</script>
