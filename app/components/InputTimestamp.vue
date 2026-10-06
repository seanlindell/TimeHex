<template>
    <div class="min-w-0">
        <div class="flex flex-wrap gap-2 min-w-0">
            <div class="min-w-0">
                 <!-- @vue-ignore -->
                 <UInputDate v-model="calendarValue" :size="fieldSize" class="readout" />
             </div>
             <div class="min-w-0">
                 <!-- @vue-ignore -->
                 <UInputTime v-model="timeValue" granularity="second" :size="fieldSize" class="readout" />
             </div>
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
const fieldSize = computed(() => isNarrow.value ? 'sm' : 'md');

const timestamp = defineModel<number>({ required: true });

// The stored value is an instant, and the server groups instants into days by
// the account's timezone — so these fields edit the account's wall clock, not
// the device's. Reading and writing in the browser zone instead would move an
// edited entry by the offset between the two.
const { fromSeconds, fromObject, timezone } = useAccountTimezone();

const calendarValue = ref<CalendarDate>(new CalendarDate(1970, 1, 1));
const timeValue = ref<Time>(new Time(0, 0, 0));

// Set while the fields are being filled in from `timestamp`, so the watcher
// below doesn't echo them straight back. It matters when the zone resolves
// late: the fields legitimately change to a different wall clock for the same
// instant, and rewriting the model from them would shift the instant instead.
let showingTimestamp = false;

/** Renders the current instant into the two fields, in the account's zone. */
function showTimestamp() {
	const dateTime = fromSeconds(timestamp.value);

	showingTimestamp = true;
	calendarValue.value = new CalendarDate(dateTime.year, dateTime.month, dateTime.day);
	timeValue.value = new Time(dateTime.hour, dateTime.minute, dateTime.second);
	nextTick(() => { showingTimestamp = false; });
}

showTimestamp();

// The zone is usually known before this mounts (it comes from the SSR payload),
// but a client-side navigation with nothing cached can resolve it afterwards.
watch(timezone, showTimestamp);

// The value the fields last wrote into the model, pending its echo. Skipping
// that one echo stops a field being typed into from re-rendering underneath the
// cursor from its own round-tripped value.
let emittedTimestamp: number | null = null;

// The parent can also move the model itself (a "15 minutes ago" button, say),
// and the fields have to follow.
watch(timestamp, (value) => {
	// Cleared as it is consumed: held indefinitely, it would also swallow a
	// later, legitimate move back to the same instant, leaving the fields
	// showing something the model no longer says.
	if (value === emittedTimestamp) {
		emittedTimestamp = null;
		return;
	}

	showTimestamp();
});

watch([calendarValue, timeValue], () => {
	if (showingTimestamp) return;

	// The instant being edited settles which side of a fall-back transition its
	// wall clock means, so an edit inside the repeated hour keeps its offset
	// instead of silently jumping an hour.
	const editedOffset = fromSeconds(timestamp.value).offset;

	emittedTimestamp = fromObject({
        year: calendarValue.value.year,
        month: calendarValue.value.month,
        day: calendarValue.value.day,
        hour: timeValue.value.hour,
        minute: timeValue.value.minute,
        second: timeValue.value.second },
        editedOffset)
        .toSeconds();
	timestamp.value = emittedTimestamp;
});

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
