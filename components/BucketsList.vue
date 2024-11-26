<template>
    <div>
        <div v-for="bucket in buckets">
            {{ bucket.name }} -
            <span :style="{ color: bucket.color }">
                {{ bucket.code }} -
                <NuxtLink :to="{ name: 'bucket-id', params: { id: bucket.id } }">
                    Edit Bucket
                </NuxtLink>
                <button @click="startTimer(bucket.id)">Start Timer</button>
            </span>
        </div>
    </div>
</template>

<script setup lang="ts">
const { data: buckets, refresh } = useFetch("/api/bucket/all");

async function startTimer(bucketId: number) {
    const response = await $fetch("/api/flow/new", {
        method: "POST",
        body: {
            timeBucketId: bucketId,
        },
    });

    await refreshNuxtData();
}
</script>
