<template>
    <div class="flex gap-2">
        <div>
             <!-- @vue-ignore -->
             <UInputDate v-model="calendarValue" size="xl" />
         </div>
         <div>
             <!-- @vue-ignore -->
             <UInputTime v-model="timeValue" granularity="second" size="xl"/>
         </div>
	</div>
</template>

<script setup lang="ts">
import { CalendarDate, Time } from '@internationalized/date'
import { DateTime } from 'luxon';

// TODO: Localstorage timezone tracking

const timestamp = defineModel<number>({ required: true });

const timestampAsDateTime = computed(() => DateTime.fromSeconds(timestamp.value));

const calendarValue = ref(new CalendarDate(
    timestampAsDateTime.value.year, 
    timestampAsDateTime.value.month, 
    timestampAsDateTime.value.day));

const timeValue = ref(new Time(
    timestampAsDateTime.value.hour, 
    timestampAsDateTime.value.minute, 
    timestampAsDateTime.value.second));

watch([calendarValue, timeValue], () => {
	timestamp.value = DateTime.fromObject({ 
        year: calendarValue.value.year, 
        month: calendarValue.value.month, 
        day: calendarValue.value.day, 
        hour: timeValue.value.hour, 
        minute: timeValue.value.minute, 
        second: timeValue.value.second })
        .toSeconds();
});

</script>