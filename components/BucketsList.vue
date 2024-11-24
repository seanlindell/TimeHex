<template>
    <div>
        <div v-for="bucket in buckets">
            {{ bucket.name }} - <span :style="{ color: bucket.color }"> {{ bucket.code }} - <NuxtLink :to="{ name: 'bucket-id', params: { id: bucket.id } }">Edit Bucket</NuxtLink></span> 
        </div>
    </div>
</template>

<script setup lang="ts">

const { data: buckets, refresh } = useFetch('/api/bucket/all');

</script>