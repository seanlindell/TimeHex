<template>
    <div>
        <!-- @vue-ignore -->
        <UInputTime v-model="timeValue" granularity="second" :hour-cycle="24" size="xl"/>
    </div>
</template>

<script setup lang="ts">
import { Time } from '@internationalized/date'

const duration = defineModel<number>({ required: true });

const timeValue = ref(new Time(
    Math.round(duration.value / 3600),
    Math.round(duration.value / 60) % 60,
    Math.round(duration.value) % 60));

watch([timeValue], () => {
	duration.value = timeValue.value.hour * 3600 + timeValue.value.minute * 60 + timeValue.value.second;
});

</script>