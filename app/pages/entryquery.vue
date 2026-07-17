<template>
	<div v-if="!loading" class="m-4">
		<div class="text-2xl mb-4"> Entry Query </div>

		<UButton size="xl" class="cursor-pointer mb-6" icon="i-heroicons:plus-circle" @click="navigateTo('/entry')">Create Manual Entry</UButton>

		<UForm :validate="validate" :state="formState" class="space-y-4" @submit="onSubmit">
			<div class="flex flex-wrap gap-10">
				<UFormField label="Start Time" name="startTime" size="xl">
					<InputTimestamp v-model="formState.startTime" />
				</UFormField>
				<UFormField label="End Time" name="endTime" size="xl">
					<InputTimestamp v-model="formState.endTime" />
				</UFormField>
			</div>
			<div class="flex flex-wrap gap-10">
				<UFormField label="Min Duration" name="minDuration" size="xl">
					<InputDuration v-model="formState.minDuration" />
				</UFormField>
				<UFormField label="Max Duration" name="maxDuration" size="xl">
					<InputDuration v-model="formState.maxDuration" />
				</UFormField>
				<UFormField label="Description" name="description" size="xl">
					<UInput v-model="formState.description" class="w-75"/>
				</UFormField>
			</div>
			<div class="flex flex-wrap gap-10">
				<UFormField label="Buckets" name="buckets" size="xl">
					<USelect v-model="formState.timeBucketIds" :items="buckets" :multiple="true" value-key="Id" label-key="Name" class="md:w-125 w-80" />
				</UFormField>
				<UFormField label="Include Deleted Buckets" name="includeDeletedBuckets" size="xl">
					<UCheckbox v-model="includeDeletedBuckets" size="xl"/>
				</UFormField>
			</div>
			<div v-if="activeTags.length > 0" class="flex flex-wrap gap-10">
				<UFormField label="Tags" name="tags" size="xl">
					<USelect v-model="formState.tagIds" :multiple="true" :items="activeTags" value-key="Id" label-key="Name" size="xl" placeholder="Tags" class="w-80" />
				</UFormField>
				<UFormField label="Matching Rules" name="matchRule" size="xl">
					<USelect v-model="formState.matchRule" :items="matchRuleOptions" class="w-75" />
				</UFormField>
			</div>
			<UButton :loading="submitting" size="xl" class="cursor-pointer" type="submit" icon="heroicons:magnifying-glass">Query</UButton>
		</UForm>

		<div v-if="queryResults != null">
			<div :style="{'borderColor': customColor as string}" class="p-2 rounded-xl border-6 m-3 space-y-3">
				<div class="text-6xl font-bold text-center" :style="{'color': customColor as string}">Query Results</div>
				<div class="text-4xl text-center">Total Entries: <span class="font-bold">{{ queryResults.EntryCount }}</span></div>
				<div class="text-4xl text-center">Total Duration: <span class="font-bold">{{ queryResults.FormattedDuration }}</span></div>
				<div v-if="queryResults.Query.length > 0" class="flex flex-wrap justify-center gap-x-10 gap-y-4">
					<UFormField label="Chart Type" size="xl">
						<USelect v-model="chartType" :items="chartTypeOptions" class="w-50" />
					</UFormField>
					<UFormField label="Group Data By" size="xl">
						<USelect v-model="chartGroupBy" :items="chartGroupByOptions" class="w-50" />
					</UFormField>
				</div>
				<div v-if="queryResults.Query.length > 0" class="flex justify-center p-3">
					<DonutChart
						v-if="chartType === 'donut'"
						:data="chartData.dataset"
						:categories="chartData.labels"
						:height="doughnutSize"
						:legend-position="LegendPosition.BottomCenter"
						:hide-legend="hideChartLegend"
						:radius="0"
						:arc-width="40"
						:type="DonutType.Full"
						:pad-angle="0.02"
					>
						<template #tooltip="{ values }">
							<div class="flex items-center gap-2">
								<div
									class="size-3 rounded-full"
									:style="{
										backgroundColor: getCategoryColor(values?.label)
									}"
								/>
								<div v-if="values">
									{{ values?.label ?? '' }}: {{ formatDuration((values[values?.label] ?? 0) * 3600) }}
								</div>
							</div>
						</template>
						<div v-if="doughnutSize > 300" class="text-center font-bold md:text-lg text-xs">
							{{ chartGroupLabels[chartGroupBy] }}
						</div>
					</DonutChart>
					<div v-else class="w-full max-w-200">
						<BarChart
							:data="barChartData"
							:height="doughnutSize"
							:categories="chartData.labels"
							:y-axis="barChartYAxis"
							stacked
							:radius="4"
							y-label="Hours"
							:y-formatter="barYFormatter"
							hide-x-axis
							:legend-position="LegendPosition.BottomCenter"
							:hide-legend="hideChartLegend"
							:legend-style="{ flexWrap: 'wrap', justifyContent: 'center' }"
						>
							<template #tooltip="{ values }">
								<div v-if="values" class="space-y-1">
									<div class="flex items-center gap-2">
										<div
											class="size-3 rounded-full"
											:style="{
												backgroundColor: getCategoryColor(hoveredBarLabel(values))
											}"
										/>
										<div class="font-bold">{{ hoveredBarLabel(values) }}</div>
									</div>
									<div>Total: {{ formatDuration(hoveredBarSeconds(values)) }}</div>
								</div>
							</template>
						</BarChart>
					</div>
				</div>
				<div
					class="flex items-center justify-center gap-2 cursor-pointer select-none"
					@click="toggleEntriesPanel"
				>
					<h2 class="text-2xl font-bold text-center">All Entries in Query</h2>
					<UIcon
						name="i-heroicons:chevron-down"
						size="35"
						:class="[
							'transition-transform duration-300',
							entriesPanelOpen ? 'rotate-180' : 'rotate-0'
						]"
					/>
				</div>
				<UCollapsible :open="entriesPanelOpen" :unmount-on-hide="false">
					<template #content>
						<div class="flex flex-wrap items-center gap-x-10 gap-y-4 mx-4 mb-2">
							<UFormField label="Sort By" size="xl">
								<USelect v-model="sortBy" :items="sortOptions" class="w-75" />
							</UFormField>
							<UFormField label="Show" size="xl">
								<div class="flex flex-wrap gap-x-6 gap-y-2">
									<UCheckbox v-model="displayOptions.description" label="Description" size="xl" />
									<UCheckbox v-model="displayOptions.bucketName" label="Bucket Name" size="xl" />
									<UCheckbox v-model="displayOptions.startTime" label="Start Time" size="xl" />
									<UCheckbox v-model="displayOptions.startDate" label="Start Date" size="xl" />
									<UCheckbox v-model="displayOptions.endTime" label="End Time" size="xl" />
									<UCheckbox v-model="displayOptions.endDate" label="End Date" size="xl" />
									<UCheckbox v-model="displayOptions.tags" label="Tags" size="xl" />
								</div>
							</UFormField>
						</div>
						<div class="flex flex-wrap gap-4 justify-center">
							<div
								v-for="entry in sortedEntries"
								:key="entry.Id"
								:style="{borderColor: entry.TimeBucketColor ?? undefined}"
								class="md:p-2 p-1 rounded-xl md:border-4 border-2 text-center hover:bg-elevated cursor-pointer max-w-120 flex flex-col justify-center"
								@click="navigateTo(`/entry/${entry.Id}`)"
							>
								<div class="md:text-5xl text-lg font-bold" :style="'color: ' + entry.TimeBucketColor">{{ entry.TimeBucketCode }}: {{ formatDuration(entry.EndTime - entry.StartTime) }}</div>
								<div v-if="displayOptions.bucketName && entry.TimeBucketName" class="md:text-2xl text-sm font-bold" :style="'color: ' + entry.TimeBucketColor">{{ entry.TimeBucketName }}</div>
								<div v-if="displayOptions.description && entry.Description" class="md:text-2xl text-sm font-bold wrap-break-word">{{ entry.Description }}</div>
								<div v-if="entryTimesLine(entry)" class="md:text-2xl text-sm font-bold">{{ entryTimesLine(entry) }}</div>
								<div v-if="displayOptions.tags && entry.Tags.length" class="flex flex-wrap justify-center gap-1 mt-1">
									<span
										v-for="tag in entry.Tags"
										:key="tag.Id"
										class="flex items-center gap-0.5 text-[10px] md:text-xs font-semibold leading-none px-1.5 py-0.5 rounded-full"
										:style="{ color: tag.Color, backgroundColor: tag.Color + '22' }"
									><Icon name="i-heroicons:tag-solid" class="shrink-0" />{{ tag.Code }}</span>
								</div>
							</div>
						</div>
					</template>
				</UCollapsible>
			</div>
		</div>
	</div>
</template>

<script setup lang="ts">
import type { FormError, FormSubmitEvent } from '@nuxt/ui';
import { DateTime } from 'luxon';
import type { Tag } from "~~/shared/types/service/Tag";
import type { Bucket } from "~~/shared/types/service/Bucket";
import type { QueryResultView } from "~~/shared/types/view/QueryResultView";
import type { EntryView } from "~~/shared/types/view/EntryView";

const includeDeletedBuckets = ref(false);
watch(includeDeletedBuckets, (newValue: boolean) => {
	if (newValue == true || loading.value || formState.timeBucketIds == undefined) return;
	sessionStorage.setItem("includeDeletedBucketsInCustomQuery", newValue.toString());
	formState.timeBucketIds = formState.timeBucketIds.filter((bucket) => activeBuckets.value.find((activeBucket) => activeBucket.Id === bucket));
});

const buckets = computed(() => {
	if (includeDeletedBuckets.value) {
		return activeBuckets.value.concat(deletedBuckets.value);
	}
	else {
		return activeBuckets.value;
	}
});

const activeBuckets = ref<Bucket[]>([]);
const deletedBuckets = ref<Bucket[]>([]);
const activeTags = ref<Tag[]>([]);
const queryResults = ref<QueryResultView | null>(null);

const submitting = ref(false);
const loading = ref(true);

const { run } = useApi();

const { width } = useWindowSize();
const doughnutSize = computed(() => (width.value > 768 ? 325 : 150));

const entriesPanelOpen = ref(false);
function toggleEntriesPanel() {
	entriesPanelOpen.value = !entriesPanelOpen.value;
}

const sortOptions = [
	{ label: "Start Time Descending", value: "start_desc" },
	{ label: "Start Time Ascending", value: "start_asc" },
	{ label: "Duration Descending", value: "duration_desc" },
	{ label: "Duration Ascending", value: "duration_asc" },
	{ label: "Bucket Name", value: "bucket_name" },
	{ label: "Description", value: "description" },
];

const sortBy = ref("start_asc");

const displayOptions = reactive({
	description: true,
	bucketName: true,
	startTime: true,
	startDate: true,
	endTime: true,
	endDate: true,
	tags: true,
});

watch(sortBy, (newValue: string) => {
	localStorage.setItem("entryQuerySortBy", newValue);
});

watch(displayOptions, (newValue: typeof displayOptions) => {
	localStorage.setItem("entryQueryDisplayOptions", JSON.stringify(newValue));
});

const sortedEntries = computed<EntryView[]>(() => {
	if (queryResults.value == null) return [];

	const entries = [...queryResults.value.Query];
	switch (sortBy.value) {
		case "start_desc": return entries.sort((a, b) => b.StartTime - a.StartTime);
		case "duration_asc": return entries.sort((a, b) => (a.EndTime - a.StartTime) - (b.EndTime - b.StartTime));
		case "duration_desc": return entries.sort((a, b) => (b.EndTime - b.StartTime) - (a.EndTime - a.StartTime));
		case "bucket_name": return entries.sort((a, b) => (a.TimeBucketName ?? "").localeCompare(b.TimeBucketName ?? ""));
		case "description": return entries.sort((a, b) => (a.Description ?? "").localeCompare(b.Description ?? ""));
		default: return entries.sort((a, b) => a.StartTime - b.StartTime);
	}
});

function formatEntryTimestamp(seconds: number, withDate: boolean, withTime: boolean) {
	if (!withDate && !withTime) return "";

	const dateTime = DateTime.fromSeconds(seconds).setLocale("en-US");
	if (withDate && withTime) return dateTime.toLocaleString(DateTime.DATETIME_MED);
	if (withDate) return dateTime.toLocaleString(DateTime.DATE_MED);
	return dateTime.toLocaleString(DateTime.TIME_SIMPLE);
}

function entryTimesLine(entry: EntryView) {
	const start = formatEntryTimestamp(entry.StartTime, displayOptions.startDate, displayOptions.startTime);
	const end = formatEntryTimestamp(entry.EndTime, displayOptions.endDate, displayOptions.endTime);

	if (start && end) return `${start} → ${end}`;
	return start || end;
}

const matchRuleOptions = [
	{ label: "Entry Bucket or All Tags Match", value: "bucket_or_all_tags" },
	{ label: "Entry Bucket or Any Tags Match", value: "bucket_or_any_tags" },
	{ label: "Entry Bucket and All Tags Match", value: "bucket_and_all_tags" },
	{ label: "Entry Bucket and Any Tags Match", value: "bucket_and_any_tags" },
];

const formState = reactive<{
	startTime: number;
	endTime: number;
	description: string | undefined;
	timeBucketIds: number[] | undefined;
	minDuration: number;
	maxDuration: number;
	tagIds: number[];
	matchRule: string;
}>({
	startTime: DateTime.now().startOf("month").toSeconds(),
	endTime: DateTime.now().endOf("month").toSeconds(),
	description: undefined,
	timeBucketIds: undefined,
	minDuration: 0,
	maxDuration: 23 * 60 * 60 + 59 * 60 + 59,
	tagIds: [],
	matchRule: "bucket_or_all_tags"
})

type Schema = typeof formState

function validate(state: Partial<Schema>): FormError[] {
  const errors = []
  if (!state.startTime) errors.push({ name: 'startTime', message: 'Required' })
  if (!state.endTime) errors.push({ name: 'endTime', message: 'Required' })
  if (errors.length > 0) return errors;
  // eslint-disable-next-line @typescript-eslint/ban-ts-comment
  // @ts-ignore
  if (state.startTime > state.endTime) {
	  errors.push({ name: 'startTime', message: 'Start time must be before end time' })
	  errors.push({ name: 'endTime', message: 'Start time must be before end time' })
  }
  return errors
}

async function onSubmit(event: FormSubmitEvent<Schema>) {
	entriesPanelOpen.value = false;

	const response = await run(
		() => $fetch<QueryResultView>("/api/query/custom", {
			method: "GET",
			params: {
				start: event.data.startTime,
				end: event.data.endTime,
				bucketIds: event.data.timeBucketIds,
				description: event.data.description,
				minDuration: event.data.minDuration,
				maxDuration: event.data.maxDuration,
				tagIds: event.data.tagIds,
				matchRule: event.data.matchRule
			}
		}),
		{ pending: submitting, errorTitle: "Couldn't run query" }
	);

	if (response) queryResults.value = response;
}

function hexToRgb(hex: string | null) {
  if (hex == null) return null;
  const result = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex);
  return result ? {
    r: parseInt(result[1]!, 16),
    g: parseInt(result[2]!, 16),
    b: parseInt(result[3]!, 16)
  } : null;
}

function rgbToHex(r: number, g: number, b: number) {
  return "#" + (1 << 24 | r << 16 | g << 8 | b).toString(16).slice(1);
}

/** Color of the most common bucket in the results (most entries; total duration breaks ties). */
const customColor = computed(() => {
	if (queryResults.value == null || queryResults.value.Query.length === 0) {
		return null;
	}

	const bucketStats = new Map<number, { color: string; count: number; duration: number }>();
	for (const entry of queryResults.value.Query) {
		if (entry.TimeBucketId == null || entry.TimeBucketColor == null) continue;
		const stats = bucketStats.get(entry.TimeBucketId) ?? { color: entry.TimeBucketColor, count: 0, duration: 0 };
		stats.count += 1;
		stats.duration += entry.EndTime - entry.StartTime;
		bucketStats.set(entry.TimeBucketId, stats);
	}

	let mostCommon: { color: string; count: number; duration: number } | null = null;
	for (const stats of bucketStats.values()) {
		if (
			mostCommon == null
			|| stats.count > mostCommon.count
			|| (stats.count === mostCommon.count && stats.duration > mostCommon.duration)
		) {
			mostCommon = stats;
		}
	}

	return mostCommon?.color ?? null;
});

const chartTypeOptions = [
	{ label: "Doughnut", value: "donut" },
	{ label: "Bar", value: "bar" },
];

const chartGroupByOptions = [
	{ label: "Bucket", value: "bucket" },
	{ label: "Tag", value: "tag" },
	{ label: "Day", value: "day" },
	{ label: "Week", value: "week" },
	{ label: "Month", value: "month" },
	{ label: "Quarter", value: "quarter" },
	{ label: "Year", value: "year" },
];

const timePeriods = ["day", "week", "month", "quarter", "year"] as const;
type TimePeriod = typeof timePeriods[number];

const chartGroupLabels: Record<string, string> = {
	bucket: "Buckets",
	tag: "Tags",
	day: "Days",
	week: "Weeks",
	month: "Months",
	quarter: "Quarters",
	year: "Years",
};

const chartType = ref("donut");
const chartGroupBy = ref("bucket");

watch(chartType, (newValue: string) => {
	localStorage.setItem("entryQueryChartType", newValue);
});

watch(chartGroupBy, (newValue: string) => {
	localStorage.setItem("entryQueryChartGroupBy", newValue);
});

function formatPeriodLabel(periodStart: DateTime, period: TimePeriod) {
	switch (period) {
		case "day": return periodStart.toLocaleString(DateTime.DATE_MED);
		case "week": return "Week of " + periodStart.toLocaleString(DateTime.DATE_MED);
		case "month": return periodStart.toFormat("LLL yyyy");
		case "quarter": return periodStart.toFormat("'Q'q yyyy");
		case "year": return periodStart.toFormat("yyyy");
	}
}

/** Blends the color toward white (positive blend) or black (negative blend); blend is -1..1. */
function shadeColor(hex: string, blend: number) {
	const rgb = hexToRgb(hex);
	if (rgb == null) return hex;

	const target = blend >= 0 ? 255 : 0;
	const amount = Math.abs(blend);
	return rgbToHex(
		Math.round(rgb.r + (target - rgb.r) * amount),
		Math.round(rgb.g + (target - rgb.g) * amount),
		Math.round(rgb.b + (target - rgb.b) * amount)
	);
}

/** Total seconds per bucket (or per tag), sorted largest first. An entry with several tags counts toward each of them.
 * Time-period groupings are sorted chronologically instead, each segment a different brightness of the average bucket color. */
const chartAggregates = computed(() => {
	if (queryResults.value == null) return [];

	if (timePeriods.includes(chartGroupBy.value as TimePeriod)) {
		const period = chartGroupBy.value as TimePeriod;

		const periodTotals = new Map<number, number>();
		for (const entry of queryResults.value.Query) {
			const periodStart = DateTime.fromSeconds(entry.StartTime).startOf(period).toSeconds();
			periodTotals.set(periodStart, (periodTotals.get(periodStart) ?? 0) + (entry.EndTime - entry.StartTime));
		}

		let sortedPeriods = Array.from(periodTotals.entries()).sort((a, b) => a[0] - b[0]);

		// The bar chart shows a slot for every period between the first and last entry, empty ones included,
		// so gaps in the data stay visible. The doughnut can't render a zero-size slice, so it skips them.
		if (chartType.value === "bar" && sortedPeriods.length > 1) {
			const lastPeriodStart = sortedPeriods[sortedPeriods.length - 1]![0];
			const filledPeriods: [number, number][] = [];
			for (
				let cursor = DateTime.fromSeconds(sortedPeriods[0]![0]);
				cursor.toSeconds() <= lastPeriodStart;
				cursor = cursor.plus({ [period]: 1 })
			) {
				filledPeriods.push([cursor.toSeconds(), periodTotals.get(cursor.toSeconds()) ?? 0]);
			}
			sortedPeriods = filledPeriods;
		}

		const baseColor = customColor.value ?? "#888888";

		return sortedPeriods.map(([periodStart, seconds], index) => ({
			label: formatPeriodLabel(DateTime.fromSeconds(periodStart), period),
			value: {
				value: seconds,
				// Earliest segment lightest, latest darkest; a single segment keeps the base color.
				color: shadeColor(baseColor, sortedPeriods.length <= 1 ? 0 : 0.4 - (index / (sortedPeriods.length - 1)) * 0.8),
			},
		}));
	}

	const aggregatedMap = new Map<string, { value: number; color: string }>();
	const addSeconds = (label: string, color: string, seconds: number) => {
		const currentValue = aggregatedMap.get(label) || { value: 0, color };
		currentValue.value += seconds;
		aggregatedMap.set(label, currentValue);
	};

	for (const entry of queryResults.value.Query) {
		const seconds = entry.EndTime - entry.StartTime;

		if (chartGroupBy.value === "tag") {
			if (entry.Tags.length === 0) {
				addSeconds("Untagged", "#888888", seconds);
			}
			else {
				for (const tag of entry.Tags) {
					addSeconds(tag.Code, tag.Color, seconds);
				}
			}
		}
		else {
			addSeconds(entry.TimeBucketCode ?? "", entry.TimeBucketColor ?? "#FFFFFF", seconds);
		}
	}

	const result = Array.from(aggregatedMap.entries()).map(([label, value]) => ({
		label,
		value,
	}));

	result.sort((a, b) => b.value.value - a.value.value);

	return result;
});

const chartData = computed(() => {
	const defaultData = {
		labels: {
			default: {
				name: 'Default Label',
				color: '#FFFFFF',
			},
		} as Record<string, BulletLegendItemInterface>,
		dataset: [0],
	};

	if (chartAggregates.value.length === 0) return defaultData;

	const dataset = chartAggregates.value.map((entry) => Math.round(entry.value.value / 36) / 100);

	const labels: Record<string, BulletLegendItemInterface> = Object.fromEntries(
		chartAggregates.value.map((entry) => [entry.label, {
			name: entry.label,
			color: entry.value.color,
		}])
	);

	return {
		labels: labels,
		dataset: dataset,
	};
});

// One row per category, zero except its own series (a stacked chart then draws one
// full-width bar per row, each in its own category color). Values stay in seconds so
// the tooltip can format exact durations; the axis converts to hours for its ticks.
const barChartData = computed(() => {
	const zeroRow = Object.fromEntries(chartAggregates.value.map((entry) => [entry.label, 0]));
	return chartAggregates.value.map((entry) => ({ ...zeroRow, [entry.label]: entry.value.value }));
});

const barChartYAxis = computed(() => chartAggregates.value.map((entry) => entry.label));

// The legend wraps onto multiple lines when needed; past this many chips even wrapping gets unwieldy, so hide it (tooltips still identify segments).
const hideChartLegend = computed(() => chartAggregates.value.length > 30);

function barYFormatter(tick: number | Date) {
	return (Number(tick) / 3600).toFixed(1);
}

/** Unovis binds each stacked bar to a wrapper — the data row sits in `datum` and `stackIndex` is the hovered series. */
type StackedBarHoverDatum = {
	datum?: Record<string, number>;
	stackIndex?: number;
};

function hoveredBarLabel(values: Record<string, unknown>) {
	const hover = values as StackedBarHoverDatum;
	if (typeof hover.stackIndex === "number") {
		return barChartYAxis.value[hover.stackIndex] ?? "";
	}

	return "";
}

function hoveredBarSeconds(values: Record<string, unknown>) {
	const hover = values as StackedBarHoverDatum;
	return Number(hover.datum?.[hoveredBarLabel(values)] ?? 0);
}

function getCategoryColor(label?: string | string[]) {
	const color = Object.values(chartData.value.labels).find(c => c.name === label)?.color;
	return Array.isArray(color) ? color[0] : color;
}

watch(formState, (newValue: Schema) => {
	sessionStorage.setItem("customQuery", JSON.stringify(newValue));
});

onMounted(() => run(async () => {
	activeBuckets.value = await $fetch<Bucket[]>("/api/bucket/all");
	deletedBuckets.value = await $fetch<Bucket[]>("/api/bucket/alldeleted");

	activeTags.value = await $fetch<Tag[]>("/api/tag/all");

	if (sessionStorage.getItem("includeDeletedBucketsInCustomQuery") != null) {
		includeDeletedBuckets.value = sessionStorage.getItem("includeDeletedBucketsInCustomQuery") == "true";
	}

	const storedSortBy = localStorage.getItem("entryQuerySortBy");
	if (storedSortBy != null && sortOptions.some((option) => option.value === storedSortBy)) {
		sortBy.value = storedSortBy;
	}

	const storedChartType = localStorage.getItem("entryQueryChartType");
	if (storedChartType != null && chartTypeOptions.some((option) => option.value === storedChartType)) {
		chartType.value = storedChartType;
	}

	const storedChartGroupBy = localStorage.getItem("entryQueryChartGroupBy");
	if (storedChartGroupBy != null && chartGroupByOptions.some((option) => option.value === storedChartGroupBy)) {
		chartGroupBy.value = storedChartGroupBy;
	}

	const storedDisplayOptions = localStorage.getItem("entryQueryDisplayOptions");
	if (storedDisplayOptions != null) {
		const parsedDisplayOptions = JSON.parse(storedDisplayOptions) as Partial<typeof displayOptions>;
		for (const key of Object.keys(displayOptions) as (keyof typeof displayOptions)[]) {
			if (typeof parsedDisplayOptions[key] === "boolean") {
				displayOptions[key] = parsedDisplayOptions[key];
			}
		}
	}

	if (sessionStorage.getItem("customQuery") != null) {
		const parsedFormstate = JSON.parse(sessionStorage.getItem("customQuery") ?? "") as Schema;
		formState.startTime = parsedFormstate.startTime;
		formState.endTime = parsedFormstate.endTime;
		formState.timeBucketIds = parsedFormstate.timeBucketIds;
		formState.description = parsedFormstate.description;
		formState.minDuration = parsedFormstate.minDuration;
		formState.maxDuration = parsedFormstate.maxDuration;


		formState.tagIds = parsedFormstate.tagIds;
		formState.tagIds = formState.tagIds.filter((tag) => activeTags.value.find((activeTag) => activeTag.Id === tag));

		formState.matchRule = matchRuleOptions.some((option) => option.value === parsedFormstate.matchRule)
			? parsedFormstate.matchRule
			: "bucket_or_all_tags";
	}
}, { pending: loading, errorTitle: "Couldn't load custom query" }));

</script>

<style>
:root {
  --vis-donut-background-color: transparent !important;
  --vis-tooltip-box-shadow: 0 4px 6px -1px rgb(0 0 0 / 0.1), 0 2px 4px -2px rgb(0 0 0 / 0.1) !important;
  --vis-tooltip-border-radius: 8px !important;
  --vis-tooltip-border-color: var(--ui-border) !important;
  --vis-tooltip-background-color: var(--ui-bg) !important;
  --vis-tooltip-text-color: var(--ui-text) !important;
  --vis-tooltip-divider: var(--ui-border) !important;
}
</style>
