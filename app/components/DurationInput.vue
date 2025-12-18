<template>
	<div class="duration-input">
		<template v-if="showHours">
			<input
				class="input"
				type="text"
				v-model="hours"
				@input="validateAndFormat('hours')"
			/><span>h</span>
		</template>
		<template v-if="showMinutes">
			<input
				class="input"
				type="text"
				v-model="minutes"
				@input="validateAndFormat('minutes')"
			/><span>m</span>
		</template>
		<template v-if="showSeconds">
			<input
				class="input"
				type="text"
				v-model="seconds"
				@input="validateAndFormat('seconds')"
			/><span>s</span>
		</template>
	</div>
</template>

<script setup>
// Props
const props = defineProps({
	showHours: { type: Boolean, default: true },
	showMinutes: { type: Boolean, default: true },
	showSeconds: { type: Boolean, default: true },
	modelValue: { type: Number, default: 0 },
});

// Emit
const emit = defineEmits(["update:modelValue"]);

// State
const hours = ref("00");
const minutes = ref("00");
const seconds = ref("00");

// Methods
const validateAndFormat = (type) => {
	let value = (
		type === "hours"
			? hours.value
			: type === "minutes"
				? minutes.value
				: seconds.value
	).replace(/\D/g, "");
	if (type === "hours") {
		if (value.length > 2) value = value.slice(-2);
		if (value.length === 1) value = "0" + value;
		let numValue = parseInt(value, 10);
		if (Number.isNaN(numValue)) numValue = 0;
		if (numValue > 23) numValue = 23;
		hours.value = numValue.toString().padStart(2, "0");
	} else {
		if (value.length > 2) value = value.slice(-2);
		if (value.length === 1) value = "0" + value;
		let numValue = parseInt(value, 10);
		if (numValue > 59) numValue = 59;
		if (Number.isNaN(numValue)) numValue = 0;
		if (type === "minutes") {
			minutes.value = numValue.toString().padStart(2, "0");
		} else {
			seconds.value = numValue.toString().padStart(2, "0");
		}
	}
};

const updateModelValue = () => {
	const h = props.showHours ? parseInt(hours.value, 10) * 3600 : 0;
	const m = props.showMinutes ? parseInt(minutes.value, 10) * 60 : 0;
	const s = props.showSeconds ? parseInt(seconds.value, 10) : 0;
	emit("update:modelValue", h + m + s);
};

const initializeState = (totalSeconds) => {
	const h = Math.floor(totalSeconds / 3600);
	const m = Math.floor((totalSeconds % 3600) / 60);
	const s = totalSeconds % 60;
	hours.value = h.toString().padStart(2, "0");
	minutes.value = m.toString().padStart(2, "0");
	seconds.value = s.toString().padStart(2, "0");
};

watch(
	() => props.modelValue,
	(newValue) => {
		initializeState(newValue);
	},
	{ immediate: true },
);

watch([hours, minutes, seconds], updateModelValue);
</script>

<style scoped>
.duration-input {
	display: flex;
	align-items: center;
}

.duration-input input.input {
	width: 3em;
	max-width: 3em;
	text-align: center;
	margin-right: 0.25em;
}

.duration-input span {
	font-size: 1.45rem;
	line-height: 2.25;
	/* Matches the input height */
	margin-right: 0.25em;
}
</style>
