<template>
	<div>
		<PageHeader title="Buckets" description="Where the time goes. Every timer and entry belongs to one bucket, and its colour paints the timeline.">
			<template #actions>
				<UButton to="/bucket" icon="i-lucide-plus" class="cursor-pointer">New bucket</UButton>
			</template>
		</PageHeader>
		<BucketsList class="mt-6" />
		<DeletedBucketsList class="mt-8" />
	</div>
</template>
