<template>
	<div>
		<PageHeader title="Goals" description="How much of a bucket a day should hold. Each goal is a range, and the day's percentage is how many of them it met.">
			<template #actions>
				<UButton to="/goal" icon="i-lucide-plus" class="cursor-pointer">New goal</UButton>
			</template>
		</PageHeader>
		<GoalsList class="mt-6" />
	</div>
</template>
