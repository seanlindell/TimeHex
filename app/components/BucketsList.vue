<template>
	<div class="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3 md:gap-4">
		<CatalogTile
			v-for="bucket in buckets"
			:key="bucket.Id"
			:to="`/bucket/${bucket.Id}`"
			:code="bucket.Code"
			:name="bucket.Name"
			:color="bucket.Color"
			:label="`Edit bucket ${bucket.Name}`"
		>
			<template #detail>Bucket</template>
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
