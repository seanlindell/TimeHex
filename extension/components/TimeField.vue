<template>
	<div v-if="cycle == null">
		<label class="label" :for="id">{{ label }}</label>
		<input :id="id" v-model="time" type="time" class="field w-auto" required >
	</div>
	<!--
		A browser draws its own time field with its own locale's clock, and a page
		cannot choose another, so an account that picked one gets lists instead.
	-->
	<fieldset v-else>
		<legend class="label">{{ label }}</legend>
		<div class="flex items-center gap-1">
			<select v-model.number="hour" class="field w-auto" :aria-label="`${label}, hour`" required>
				<option v-for="value in hours" :key="value" :value="value">{{ hourText(value) }}</option>
			</select>
			<span aria-hidden="true">:</span>
			<select v-model.number="minute" class="field w-auto" :aria-label="`${label}, minute`" required>
				<option v-for="value in 60" :key="value" :value="value - 1">{{ pad(value - 1) }}</option>
			</select>
			<select v-if="cycle === 'h12'" v-model="period" class="field w-auto" :aria-label="`${label}, AM or PM`">
				<option value="AM">AM</option>
				<option value="PM">PM</option>
			</select>
		</div>
	</fieldset>
</template>

<script setup lang="ts">
import { computed, useId } from "vue";
import { chosenHourCycle, type ClockFormat } from "../../shared/utils/clockFormat";

const props = defineProps<{ label: string; clockFormat: ClockFormat }>();
/** `HH:mm`, as a trigger stores it whatever the clock. */
const time = defineModel<string>({ required: true });

const id = useId();
const cycle = computed(() => chosenHourCycle(props.clockFormat));
const pad = (value: number) => String(value).padStart(2, "0");

const parts = computed(() => {
	const [hours, minutes] = time.value.split(":").map(Number);
	return { hour: hours || 0, minute: minutes || 0 };
});
function set(hours: number, minutes: number) {
	time.value = `${pad(hours)}:${pad(minutes)}`;
}

/** The hours (0–23) on offer: all of them, or those of the chosen half of the day. */
const hours = computed(() => cycle.value === "h12"
	? Array.from({ length: 12 }, (_, index) => index + (parts.value.hour < 12 ? 0 : 12))
	: Array.from({ length: 24 }, (_, index) => index));
const hourText = (value: number) => (cycle.value === "h12" ? String(value % 12 || 12) : pad(value));

const hour = computed({ get: () => parts.value.hour, set: (value) => set(value, parts.value.minute) });
const minute = computed({ get: () => parts.value.minute, set: (value) => set(parts.value.hour, value) });
const period = computed({
	get: () => (parts.value.hour < 12 ? "AM" : "PM"),
	set: (value) => set((parts.value.hour % 12) + (value === "PM" ? 12 : 0), parts.value.minute),
});
</script>
