<template>
	<div>
		<PageHeader title="Tags" description="A second axis across buckets: tag an entry or a running timer, then query by tag.">
			<template #actions>
				<UButton to="/tag" icon="i-lucide-plus" class="cursor-pointer">New tag</UButton>
			</template>
		</PageHeader>
		<TagList class="mt-6" />
	</div>
</template>
