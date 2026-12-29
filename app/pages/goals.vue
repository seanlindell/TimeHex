<template>
	<div>
		<PageHeader title="Goals" description="How much time each part of your day should get.">
			<UButton to="/goal" label="Create goal" icon="i-lucide-plus" size="lg" />
		</PageHeader>
		<GoalsList />
	</div>
</template>

<script setup lang="ts">
useHead({ title: "Goals" });
</script>
