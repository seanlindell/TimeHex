<template>
    <div>
        <!-- @vue-ignore -->
        <UInputTime :id="id" v-model="timeValue" granularity="second" :hour-cycle="24" size="xl"/>
    </div>
</template>

<script setup lang="ts">
import { Time } from '@internationalized/date'

// A form field gives every input inside it the same id, and one field can hold several durations.
const id = useId();
const duration = defineModel<number>({ required: true });

const timeValue = ref(new Time(
    Math.floor(duration.value / 3600),
    Math.floor(duration.value / 60) % 60,
    Math.floor(duration.value) % 60));

watch([timeValue], () => {
	duration.value = timeValue.value.hour * 3600 + timeValue.value.minute * 60 + timeValue.value.second;
});

</script>