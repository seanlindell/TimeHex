<template>
	<div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
		<CatalogTile
			v-for="bucket in buckets"
			:key="bucket.Id"
			:to="`/bucket/${bucket.Id}`"
			:code="bucket.Code"
			:name="bucket.Name"
			:color="bucket.Color"
			:label="`Edit bucket ${bucket.Name}`"
		>
			<template #detail>{{ bucket.Code }}</template>
		</CatalogTile>
		<NewTile to="/bucket" text="New bucket" label="Create bucket" />
	</div>
</template>

<script setup lang="ts">
import type { Bucket } from "~~/shared/types/service/Bucket";

const { watchFetchError } = useApi();
const { data: buckets, error: bucketsError } = useFetch<Bucket[]>("/api/bucket/all", { key: "buckets-all" });
watchFetchError(bucketsError, "Couldn't load buckets");
</script>
