<template>
	<!-- A day to try out: three parts of it can be changed, and the score follows, by the same rule the app scores with. -->
	<section aria-labelledby="sample-day" class="space-y-4 sm:space-y-6">
		<DayBand :entries="entries" :day-start="0" :day-end="24 * HOUR" :clock="clock" :hour-of="(seconds) => Math.floor(seconds / HOUR) % 24" tall />

		<!-- Below lg the score sits beside the title, right above the choices, so a tap and what it changes are on one screen. -->
		<div class="grid gap-x-6 lg:gap-x-10 gap-y-4 sm:gap-y-6 grid-cols-[minmax(0,1fr)_auto] lg:grid-cols-[minmax(0,1.1fr)_auto_minmax(0,1fr)] lg:grid-rows-[auto_1fr]">
			<div class="self-center lg:self-start">
				<h2 id="sample-day" class="display text-2xl md:text-3xl text-highlighted text-balance">This Tuesday could go differently. Try it.</h2>
				<p class="mt-2 text-muted text-pretty" role="status">{{ reason }}</p>
			</div>
			<div class="w-28 lg:w-42 lg:row-span-2 text-center" role="status">
				<HexScore :value="score" :size="168" :stroke="8" />
				<p class="mt-1.5 text-sm text-muted">{{ met }} of {{ goals.length }} goals met</p>
			</div>
			<div class="col-span-2 lg:col-span-1 lg:row-start-2 space-y-4">
				<fieldset v-for="slot in SLOTS" :key="slot.key" class="sm:flex">
					<legend class="sm:float-left w-full sm:w-18 mb-2 sm:mb-0 sm:h-11 sm:leading-11 font-semibold text-highlighted tabular-nums">{{ slot.label }}</legend>
					<!-- A box of their own, so a choice that wraps stays under the others and not under the time. -->
					<div class="flex flex-wrap flex-1 gap-2 min-w-0">
						<label
							v-for="option in slot.options"
							:key="option.name"
							class="flex items-center gap-2 h-11 px-3 rounded-xl border-3 font-semibold cursor-pointer transition-colors motion-reduce:transition-none has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-primary"
							:class="picks[slot.key] === option.name ? 'text-highlighted' : 'border-default text-muted hover:text-highlighted hover:border-accented'"
							:style="picks[slot.key] === option.name ? { borderColor: KINDS[option.kind].color, backgroundColor: `color-mix(in oklab, ${KINDS[option.kind].color} var(--th-tint), transparent)` } : undefined"
						>
							<input v-model="picks[slot.key]" type="radio" :name="`sample-${slot.key}`" :value="option.name" class="sr-only">
							<span class="w-3 h-3 rounded-sm" :style="{ backgroundColor: KINDS[option.kind].color }" aria-hidden="true" />{{ option.name }}
						</label>
					</div>
				</fieldset>
			</div>
			<ul class="col-span-2 lg:col-span-1 lg:col-start-3 lg:row-start-1 lg:row-span-2 space-y-3.5">
				<li v-for="goal in goals" :key="goal.name" class="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-1.5">
					<span class="font-semibold text-highlighted">{{ goal.name }} <span class="font-normal text-muted">{{ goal.target }}</span></span>
					<span class="flex items-center gap-1.5 text-sm font-semibold tabular-nums" :class="goal.met ? 'text-primary' : 'text-error'">
						{{ formatHoursMinutes(goal.duration) }}<Icon :name="goal.met ? 'i-lucide-check' : 'i-lucide-x'" aria-hidden="true" /><span class="sr-only">{{ goal.met ? " met" : " not met" }}</span>
					</span>
					<span class="relative col-span-2 h-2 rounded-full bg-accented" aria-hidden="true">
						<span class="block h-full rounded-full transition-[width] duration-500 motion-reduce:transition-none" :style="{ width: `${goal.bar.fill}%`, backgroundColor: goal.color }" />
						<span v-for="mark in goal.bar.marks" :key="mark" class="absolute -inset-y-1 w-0.5 rounded-full bg-(--ui-text-highlighted)" :style="{ left: `calc(${mark}% - 1px)` }" />
					</span>
				</li>
			</ul>
		</div>
	</section>
</template>

<script setup lang="ts">
import { goalDayStatus, goalPercentageShare } from "~/utils/server/dayPercentageMath";

const HOUR = 3600;

const KINDS = {
	sleep: { code: "SLP", name: "Sleep", color: "#6366f1" },
	move: { code: "MOVE", name: "Move", color: "#22c55e" },
	focus: { code: "FOC", name: "Focus", color: "#3b82f6" },
	meet: { code: "MEET", name: "Meetings", color: "#94a3b8" },
	family: { code: "FAM", name: "Family", color: "#ec4899" },
	screen: { code: "TV", name: "Screen", color: "#ef4444" },
	read: { code: "READ", name: "Reading", color: "#a855f7" },
	home: { code: "HOME", name: "Home", color: "#eab308" },
} as const;
type Kind = keyof typeof KINDS;

// The three hours that change, each with what could fill it.
const SLOTS = [
	{ key: "morning", label: "7:00 am", start: 7, end: 7.75, options: [{ name: "Scroll", kind: "screen" }, { name: "Run", kind: "move" }] },
	{ key: "afternoon", label: "1:00 pm", start: 13, end: 15, options: [{ name: "Meetings", kind: "meet" }, { name: "Focus", kind: "focus" }] },
	{ key: "evening", label: "7:30 pm", start: 19.5, end: 21.5, options: [{ name: "Sofa and TV", kind: "screen" }, { name: "Board games", kind: "family" }, { name: "A novel", kind: "read" }] },
] as const satisfies readonly { key: string; label: string; start: number; end: number; options: readonly { name: string; kind: Kind }[] }[];
type SlotKey = (typeof SLOTS)[number]["key"];

const picks = reactive<Record<SlotKey, string>>({ morning: "Scroll", afternoon: "Focus", evening: "Sofa and TV" });

const FIXED: [Kind, number, number][] = [
	["sleep", 0, 6.75], ["home", 7.75, 8.25], ["focus", 9, 11.5], ["meet", 11.5, 12.25], ["home", 12.25, 13],
	["meet", 15, 17], ["home", 17.5, 18.25], ["family", 18.25, 19.5], ["sleep", 22.5, 24],
];

const entries = computed(() => [
	...FIXED.map(([kind, start, end]) => ({ kind, start, end })),
	...SLOTS.map((slot) => ({ kind: slot.options.find((option) => option.name === picks[slot.key])!.kind as Kind, start: slot.start, end: slot.end })),
].sort((a, b) => a.start - b.start).map((entry) => ({ id: entry.start, start: entry.start * HOUR, end: entry.end * HOUR, kind: entry.kind, ...KINDS[entry.kind] })));

const goals = computed(() => ([
	{ name: "Focus", target: "at least 4 hours", kind: "focus", min: 4 * HOUR, max: null },
	{ name: "Move", target: "at least 30 minutes", kind: "move", min: 0.5 * HOUR, max: null },
	{ name: "Family time", target: "at least 1 hour", kind: "family", min: HOUR, max: null },
	{ name: "Less screen", target: "at most 2 hours", kind: "screen", min: null, max: 2 * HOUR },
] satisfies { name: string; target: string; kind: Kind; min: number | null; max: number | null }[]).map((goal) => {
	const duration = entries.value.filter((entry) => entry.kind === goal.kind).reduce((sum, entry) => sum + entry.end - entry.start, 0);
	return {
		...goal,
		duration,
		weight: 1,
		color: KINDS[goal.kind].color,
		met: goalDayStatus(duration, goal.min, goal.max) === "complete",
		bar: goalBar(duration, goal.min, goal.max),
	};
}));

const met = computed(() => goals.value.filter((goal) => goal.met).length);
const score = computed(() => {
	const shares = goals.value.map((goal) => goalPercentageShare(goal, "weight_per_goal"));
	const numerator = shares.reduce((sum, share) => sum + share.numerator, 0);
	return Math.max(0, Math.min(100, (numerator / shares.length) * 100));
});

// What stands between this day and 100%, the costliest first: time over a limit takes points away, time short of a goal only withholds them.
const reason = computed(() => {
	const over = goals.value.find((goal) => goal.max != null && goal.duration > goal.max);
	if (over) return `${formatHoursMinutes(over.duration - over.max!)} over the screen limit lowers your score.`;
	const short = goals.value.find((goal) => goal.min != null && goal.duration < goal.min);
	if (short) return `${short.name} is ${formatHoursMinutes(short.min! - short.duration)} short of its goal.`;
	return "Every goal is met.";
});

function clock(seconds: number): string {
	const hour = Math.floor(seconds / HOUR) % 24;
	const minute = Math.round((seconds % HOUR) / 60);
	return `${hour % 12 || 12}:${String(minute).padStart(2, "0")} ${hour < 12 ? "AM" : "PM"}`;
}
</script>
