<template>
    <div>
        <div v-for="bucket in buckets">
            {{ bucket.name }} - <span :style="{ color: bucket.color }"> {{ bucket.code }} </span>
        </div>
    </div>
</template>

<script setup lang="ts">

const { data: buckets, refresh } = useFetch('/api/bucket/all');

</script>