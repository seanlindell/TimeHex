<template>
	<div
		class="goal-completion-chart"
		:style="{ '--gc-paint': `url(#${gradientId})` }"
	>
		<!-- Per-segment colour: a horizontal gradient whose stops map each sample's
		     completion % to the shared red→cyan scale. unovis paints the line/area
		     with it via the --gc-paint CSS variable (see the <style> block). -->
		<svg width="0" height="0" aria-hidden="true" class="absolute">
			<defs>
				<linearGradient :id="gradientId" x1="0" y1="0" x2="1" y2="0">
					<stop
						v-for="(stop, index) in gradientStops"
						:key="index"
						:offset="`${stop.offset}%`"
						:stop-color="stop.color"
					/>
				</linearGradient>
			</defs>
		</svg>

		<AreaChart
			v-if="series.length > 1"
			:data="series"
			:categories="categories"
			:height="height"
			:curve-type="CurveType.Linear"
			:x-formatter="xFormatter"
			:y-formatter="yFormatter"
			:tooltip-title-formatter="tooltipTitle"
			:x-domain="xDomain"
			:x-explicit-ticks="xExplicitTicks"
			:x-num-ticks="xNumTicks"
			:y-domain="[0, 100]"
			x-label="Time of day"
			y-label="Goal completion"
			:hide-legend="true"
		/>
		<p v-else class="text-center text-gray-500 dark:text-gray-400 py-10">
			No goal activity yet today.
		</p>
	</div>
</template>

<script setup lang="ts">
import { CurveType } from "vue-chrts";
import type {
	DashboardWidgetConfig,
	GoalCompletionXAxisSpan,
} from "~~/shared/widgets/config";
import { DEFAULT_GOAL_COMPLETION_X_AXIS_SPAN } from "~~/shared/widgets/config";
import type { GoalCompletionPointView } from "~~/shared/types/view/GoalCompletionPointView";

const props = defineProps<{ config: DashboardWidgetConfig | null }>();

// Per-instance setting: scale the x-axis to the whole day or only up to now.
const xAxisSpan = computed<GoalCompletionXAxisSpan>(() =>
	props.config?.type === "goal-completion-today"
		? props.config.xAxisSpan
		: DEFAULT_GOAL_COMPLETION_X_AXIS_SPAN,
);

const { watchFetchError } = useApi();

// Today's overall goal-completion percentage sampled minute-by-minute (in the
// user's timezone), computed server-side with the same formula the Goal Progress
// circle uses (and including the running flow).
const { data, error } = await useFetch<GoalCompletionPointView[]>(
	"/api/composite/goalcompletionseries",
);
watchFetchError(error, "Couldn't load goal completion");

const series = computed(() => data.value ?? []);

// Unique per instance so duplicate widgets don't share/clobber the same gradient.
const gradientId = `goal-completion-gradient-${useId()}`;

// Build the horizontal gradient stops: each segment takes the colour of its
// starting sample (red→cyan via getGradientColor). We only emit a stop where the
// colour changes — holding the previous colour up to the boundary then switching —
// so flat stretches stay one solid colour and the count stays small.
const gradientStops = computed<{ offset: number; color: string }[]>(() => {
	const points = series.value;
	const count = points.length;
	if (count < 2) return [];

	const stops: { offset: number; color: string }[] = [];
	let previous = getGradientColor(points[0]!.Completion);
	stops.push({ offset: 0, color: previous });

	for (let i = 1; i < count; i++) {
		const color = getGradientColor(points[i]!.Completion);
		if (color !== previous) {
			const offset = (i / (count - 1)) * 100;
			stops.push({ offset, color: previous });
			stops.push({ offset, color });
			previous = color;
		}
	}

	stops.push({ offset: 100, color: previous });
	return stops;
});

// The line/area are painted by the gradient (via --gc-paint); this solid colour is
// only the tooltip's category dot, so the current completion colour is a fine match.
const categories = computed(() => ({
	Completion: {
		name: "Goal completion",
		color: getGradientColor(series.value.at(-1)?.Completion ?? 0),
	},
}));

// Samples are one-per-minute starting at local midnight, so a data index is its
// minute of the day. In "full-day" mode we pin the domain to 00:00–24:00 with
// fixed every-6-hours ticks (the line still only reaches "now"); in "day-so-far"
// mode we let the axis auto-fit the plotted range with ~6 ticks.
const MINUTES_IN_DAY = 24 * 60;
const dayTicks = [0, 360, 720, 1080, MINUTES_IN_DAY];

const isFullDay = computed(() => xAxisSpan.value === "full-day");
const xDomain = computed<[number, number] | undefined>(() =>
	isFullDay.value ? [0, MINUTES_IN_DAY] : undefined,
);
const xExplicitTicks = computed<number[] | undefined>(() =>
	isFullDay.value ? dayTicks : undefined,
);
const xNumTicks = computed<number | undefined>(() =>
	isFullDay.value ? undefined : 6,
);

const xFormatter = (i: number) => {
	const minute = Math.round(i);
	// Within the plotted range, prefer the server's label (correct across DST).
	const point = series.value[minute];
	if (point) return point.Time;
	if (minute >= MINUTES_IN_DAY) return "24:00";
	return `${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`;
};
const yFormatter = (v: number) => `${Math.round(v)}%`;

// Tooltip shows a friendlier 12-hour clock instead of the axis's 24-hour labels.
const tooltipTitle = (point: GoalCompletionPointView) => to12Hour(point.Time);
function to12Hour(time: string): string {
	const [hours, minutes] = time.split(":").map(Number);
	const period = (hours ?? 0) < 12 ? "AM" : "PM";
	const hour12 = (hours ?? 0) % 12 || 12;
	return `${hour12}:${String(minutes ?? 0).padStart(2, "0")} ${period}`;
}

// Fill the available width (the chart is responsive) with a height that adapts to
// the viewport.
const { width } = useWindowSize();
const height = computed(() => (width.value > 768 ? 260 : 220));
</script>

<style>
/* nuxt-charts (unovis) tooltips don't follow the app theme by default — map their
   CSS variables onto our design tokens so they respect dark/light mode. */
:root {
	--vis-tooltip-box-shadow: 0 4px 6px -1px rgb(0 0 0 / 0.1),
		0 2px 4px -2px rgb(0 0 0 / 0.1) !important;
	--vis-tooltip-border-radius: 8px !important;
	--vis-tooltip-border-color: var(--ui-border) !important;
	--vis-tooltip-background-color: var(--ui-bg) !important;
	--vis-tooltip-text-color: var(--ui-text) !important;
	--vis-tooltip-title-color: var(--ui-text) !important;
	--vis-tooltip-divider: var(--ui-border) !important;
}

/* On narrow screens the unovis tooltip (whose root has `min-width: max-content`)
   can grow wider than the chart container. When that happens unovis stops
   clamping it inside the container and the tooltip spills off the side of the
   widget. Cap its width and let the labels wrap so it always fits — which lets
   unovis keep it inside the chart again. The emotion class label suffix
   ("-tooltip") is stable across builds. */
@media (max-width: 768px) {
	.goal-completion-chart [class*="-tooltip"] {
		min-width: 0 !important;
		max-width: 60vw !important;
		white-space: normal !important;
	}
	/* The label/value cells set `white-space: nowrap` inline; allow them to wrap. */
	.goal-completion-chart [class*="-tooltip"] span {
		white-space: normal !important;
	}
}

/* Repaint unovis's line stroke and area fill with our per-segment gradient. The
   emotion class label suffix ("-linePath" / "-area") is stable across builds. */
.goal-completion-chart path[class*="-linePath"] {
	stroke: var(--gc-paint) !important;
}
.goal-completion-chart path[class*="-area"]:not([class*="LinePath"]) {
	fill: var(--gc-paint) !important;
	fill-opacity: 0.25 !important;
}
</style>
