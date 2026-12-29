<template>
	<div class="flex items-center gap-3 min-w-0 px-2 py-1.5 cursor-pointer">
		<BucketCode :code="props.bucketBlock.Code" :color="props.bucketBlock.Color" class="w-24" />{{ " " }}
		<div class="text-base font-semibold text-highlighted flex-1 min-w-0 wrap-anywhere">{{ props.bucketBlock.Name }}</div>
	</div>
</template>

<script lang="ts" setup>
import type { Bucket } from "~~/shared/types/service/Bucket";

const props = defineProps<{
	bucketBlock: Bucket
}>();
</script>
