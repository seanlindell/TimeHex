<template>
	<div class="flex flex-col gap-4">
		<UFormField v-for="bound in bounds" :key="bound.key" :label="bound.label">
			<div class="flex flex-wrap items-center gap-2">
				<USelect
					:model-value="modeFor(bound.key)"
					:items="modeItems"
					:disabled="timezone == null"
					value-key="value"
					label-key="label"
					:aria-label="bound.label"
					class="w-full sm:w-auto sm:min-w-64"
					@update:model-value="(value: string) => setMode(bound.key, value)"
				/>
				<!-- @vue-ignore -->
				<UInputDate
					v-if="modeFor(bound.key) === FIXED"
					:model-value="calendarFor(bound.key)"
					:aria-label="`${bound.label} date`"
					@update:model-value="(value: CalendarDate | null) => setFixed(bound.key, value)"
				/>
			</div>
		</UFormField>
	</div>
</template>

<script setup lang="ts">
import { parseDate, type CalendarDate } from "@internationalized/date";
import {
	DATE_RANGE_PRESETS,
	DATE_RANGE_PRESET_LABELS,
	type DateBound,
	type DateRangeConfig,
	type DateRangePreset,
} from "~~/shared/widgets/dateRange";

/**
 * Reusable editor for a `DateRangeConfig`. Each bound (start/end) is a select of
 * the relative presets plus "Specific date"; choosing the latter reveals a date
 * input. Widget-agnostic — any config-bearing widget can embed this.
 */
const { todayDateString, timezone } = useAccountTimezone();
const model = defineModel<DateRangeConfig>({ required: true });

// Sentinel for the "pick a specific date" select option (distinct from presets).
const FIXED = "fixed";

const bounds = [
	{ key: "start", label: "Start" },
	{ key: "end", label: "End" },
] as const;
type BoundKey = (typeof bounds)[number]["key"];

const modeItems = [
	...DATE_RANGE_PRESETS.map((preset) => ({ value: preset, label: DATE_RANGE_PRESET_LABELS[preset] })),
	{ value: FIXED, label: "Specific date" },
];

function modeFor(key: BoundKey): string {
	const bound = model.value[key];
	return bound.kind === "fixed" ? FIXED : bound.preset;
}

function calendarFor(key: BoundKey): CalendarDate {
	const bound = model.value[key];
	if (bound.kind === "fixed") {
		try {
			return parseDate(bound.date);
		} catch {
			// Malformed stored date → fall back to today rather than crashing the picker.
		}
	}
	return parseDate(todayDateString.value);
}

function update(key: BoundKey, bound: DateBound) {
	model.value = { ...model.value, [key]: bound };
}

function setMode(key: BoundKey, value: string) {
	if (value === FIXED) {
		// Seed the date input with the bound's current calendar date (or today).
		update(key, { kind: "fixed", date: calendarFor(key).toString() });
	} else {
		update(key, { kind: "preset", preset: value as DateRangePreset });
	}
}

function setFixed(key: BoundKey, value: CalendarDate | null) {
	if (value == null) return;
	update(key, { kind: "fixed", date: value.toString() });
}
</script>
