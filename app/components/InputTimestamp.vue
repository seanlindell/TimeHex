<template>
    <div class="min-w-0">
        <div class="flex flex-wrap gap-2 min-w-0">
            <div class="min-w-0">
                 <!-- @vue-ignore -->
                 <UInputDate :model-value="calendarValue" :size="fieldSize" @update:model-value="setDate" />
             </div>
             <div class="min-w-0">
                 <!-- @vue-ignore -->
                 <UInputTime :key="fieldHourCycle ?? 'automatic'" :model-value="timeValue" granularity="second" :hour-cycle="fieldHourCycle" :size="fieldSize" @update:model-value="setTime" />
             </div>
        </div>
        <p v-if="invalid" role="alert" class="text-sm text-error mt-1">
            {{ timezone ? "This time does not exist in " + timezone + ". Choose another time." : "Waiting for the account timezone." }}
        </p>
        <div v-else-if="occurrences.length > 1" class="flex flex-wrap gap-2 mt-2" role="group" aria-label="Repeated time">
            <UButton
                v-for="(option, index) in occurrences"
                :key="option.offset"
                type="button"
                size="sm"
                :variant="option.toSeconds() === timestamp ? 'solid' : 'outline'"
                :aria-pressed="option.toSeconds() === timestamp"
                @click="chooseOccurrence(option.offset)"
            >{{ index === 0 ? 'First' : 'Second' }} (UTC{{ option.toFormat('ZZ') }})</UButton>
        </div>
        <div v-if="zoneLabel" class="text-xs text-muted mt-1">{{ zoneLabel }}</div>
	</div>
</template>

<script setup lang="ts">
import { CalendarDate, Time } from '@internationalized/date'
import { useMediaQuery } from '@vueuse/core'

// A date field and a seconds-granularity time field side by side at size xl are
// wider than a phone, which scrolled the dialogs holding them sideways. Below
// Tailwind's `sm` they shrink, and `flex-wrap` stacks them if they still don't
// fit. `useMediaQuery` reports false during SSR, so the server renders the
// desktop size and the client corrects it on mount.
const isNarrow = useMediaQuery('(max-width: 639px)');
const fieldSize = computed(() => isNarrow.value ? 'md' : 'xl');

const timestamp = defineModel<number>({ required: true });

// The stored value is an instant, and the server groups instants into days by
// the account's timezone — so these fields edit the account's wall clock, not
// the device's. Reading and writing in the browser zone instead would move an
// edited entry by the offset between the two.
const { fromSeconds, fromObject, timezone } = useAccountTimezone();

// Under Automatic the field picks the clock itself, from the app's locale.
// The field reads its clock only as it is created, and would go on typing on the
// old one, so its `key` replaces it when the setting changes.
const { chosen: chosenClock } = useClockFormat();
const fieldHourCycle = computed(() => chosenClock.value == null ? undefined : chosenClock.value === "h12" ? 12 : 24);

const invalid = defineModel<boolean>("invalid", { required: true });
const calendarValue = shallowRef<CalendarDate>();
const timeValue = shallowRef<Time>();
// Keep the loaded or explicitly chosen offset even across intermediate
// keystrokes outside the repeated hour (for example while retyping 01).
const preferredOffset = ref<number>();

function showTimestamp() {
	const dateTime = fromSeconds(timestamp.value);
	preferredOffset.value = dateTime.offset;
	calendarValue.value = new CalendarDate(dateTime.year, dateTime.month, dateTime.day);
	timeValue.value = new Time(dateTime.hour, dateTime.minute, dateTime.second);
}

showTimestamp();
watch(timezone, showTimestamp);

const reading = computed(() => {
	const date = calendarValue.value;
	const time = timeValue.value;
	if (!date || !time) return null;
	return fromObject({
		year: date.year, month: date.month, day: date.day,
		hour: time.hour, minute: time.minute, second: time.second,
	}, preferredOffset.value);
});
const occurrences = computed(() => reading.value?.isValid
	? reading.value.getPossibleOffsets().sort((a, b) => a.toMillis() - b.toMillis())
	: []);

// A field edit must not re-render the segments underneath the cursor. A
// parent change (such as "15m ago") must replace both fields and the offset.
watch(timestamp, (value) => {
	if (value !== reading.value?.toSeconds()) showTimestamp();
});

watch(reading, (value) => { invalid.value = !value?.isValid; }, { immediate: true });

// Only user input writes an instant. Rendering a loaded timestamp or a
// refreshed account timezone must never echo a conversion back to the form.
function applyEdit() {
	const value = reading.value;
	if (value?.isValid) timestamp.value = value.toSeconds();
}

function setDate(date?: CalendarDate) {
	calendarValue.value = date;
	applyEdit();
}

function setTime(time?: Time) {
	timeValue.value = time;
	applyEdit();
}

function chooseOccurrence(offset: number) {
	preferredOffset.value = offset;
	applyEdit();
}

// Only worth saying when the two disagree: with the account zone applied the
// fields deliberately stop matching the device clock, and a picker showing a
// time other than the one on the user's own screen is its own confusion.
// Resolved after mount so the server, which has no device zone, doesn't render
// a label the client would then have to correct.
const deviceTimezone = ref<string | null>(null);
onMounted(() => { deviceTimezone.value = Intl.DateTimeFormat().resolvedOptions().timeZone || null; });

const zoneLabel = computed(() => {
	if (timezone.value == null || deviceTimezone.value == null) return null;
	if (timezone.value === deviceTimezone.value) return null;

	return `Times in ${timezone.value} (account timezone)`;
});

</script>
