<template>
    <div>
        <div v-for="entry in entries">
            {{ entry.time_buckets?.code }} - {{ entry.time_entries.start_time }} - {{ entry.time_entries.end_time }} - {{ entry.time_entries.description }}
        </div>
    </div>
</template>

<script setup lang="ts">

const { data: entries, refresh } = useFetch('/api/entry/today');

</script>