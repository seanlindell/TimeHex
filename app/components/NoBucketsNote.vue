<template>
	<!-- Below a bucket picker with nothing in it: the form can't be saved without a bucket, and its own form comes back here. -->
	<p class="mt-2 text-sm text-muted">
		You have no buckets to choose from.
		<NuxtLink to="/bucket" class="rounded-sm font-semibold text-primary underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary">Create a bucket first</NuxtLink>
	</p>
</template>
