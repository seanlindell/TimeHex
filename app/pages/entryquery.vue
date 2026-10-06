<template>
	<div v-if="!loading">
		<PageHeader title="Entry query" subtitle="Find entries by time, bucket, tag or text">
			<template #action>
				<UButton to="/entry" size="lg" icon="i-lucide-plus">Add entry</UButton>
			</template>
		</PageHeader>

		<UForm :validate="validate" :state="formState" class="surface p-5 md:p-6 flex flex-col gap-5" @submit="onSubmit">
			<div class="grid gap-5 lg:grid-cols-2">
				<UFormField label="From" name="startTime" size="xl">
					<InputTimestamp v-model="formState.startTime" />
				</UFormField>
				<UFormField label="To" name="endTime" size="xl">
					<InputTimestamp v-model="formState.endTime" />
				</UFormField>
				<UFormField label="Shortest" name="minDuration" size="xl">
					<InputDuration v-model="formState.minDuration" />
				</UFormField>
				<UFormField label="Longest" name="maxDuration" size="xl">
					<InputDuration v-model="formState.maxDuration" />
				</UFormField>
			</div>
			<UFormField label="Description contains" name="description" size="xl">
				<UInput v-model="formState.description" placeholder="Any description" class="w-full" />
			</UFormField>
			<div class="grid gap-5 lg:grid-cols-2">
				<UFormField label="Buckets" name="buckets" size="xl">
					<USelect v-model="formState.timeBucketIds" :items="buckets" :multiple="true" value-key="Id" label-key="Name" placeholder="Any bucket" class="w-full" />
				</UFormField>
				<UFormField v-if="activeTags.length > 0" label="Tags" name="tags" size="xl">
					<USelect v-model="formState.tagIds" :multiple="true" :items="activeTags" value-key="Id" label-key="Name" placeholder="Any tag" class="w-full" />
				</UFormField>
			</div>
			<UCheckbox v-model="includeDeletedBuckets" label="Include deleted buckets" />
			<UFormField v-if="activeTags.length > 0" label="An entry matches when" name="matchRule" size="xl">
				<USelect v-model="formState.matchRule" :items="matchRuleOptions" class="w-full lg:w-1/2" />
			</UFormField>
			<div class="border-t border-default pt-5 mt-1">
				<UButton :loading="submitting" size="lg" type="submit" icon="i-lucide-search">Query</UButton>
			</div>
		</UForm>

		<section v-if="queryResults != null" class="mt-8" aria-labelledby="results-heading">
			<h2 id="results-heading" class="text-lg font-semibold text-highlighted mb-3">Results</h2>

			<div class="grid grid-cols-2 gap-3 md:gap-4 max-w-xl">
				<div class="rounded-tile p-4 md:p-5" :style="resultPaint">
					<div class="text-sm font-medium opacity-85">Entries</div>
					<div class="mt-2 text-4xl md:text-5xl font-semibold tracking-tight tabular leading-none">{{ queryResults.EntryCount }}</div>
				</div>
				<div class="rounded-tile p-4 md:p-5" :style="resultPaint">
					<div class="text-sm font-medium opacity-85">Total time</div>
					<div class="mt-2 text-4xl md:text-5xl font-semibold tracking-tight tabular leading-none">{{ queryResults.FormattedDuration }}</div>
				</div>
			</div>

			<div v-if="queryResults.Query.length > 0" class="surface p-5 md:p-6 mt-4">
				<div class="flex flex-wrap gap-4">
					<UFormField label="Chart" size="lg">
						<USelect v-model="chartType" :items="chartTypeOptions" class="w-40" />
					</UFormField>
					<UFormField label="Group by" size="lg">
						<USelect v-model="chartGroupBy" :items="chartGroupByOptions" class="w-40" />
					</UFormField>
				</div>
				<div class="flex justify-center pt-5">
					<ChartsDurationDonutChart
						v-if="chartType === 'donut'"
						:categories="chartCategories"
						:size="doughnutSize"
						:arc-width="34"
						:hide-legend="hideChartLegend"
					>
						<div v-if="doughnutSize > 300" class="text-center font-semibold text-highlighted">
							{{ chartGroupLabels[chartGroupBy] }}
						</div>
					</ChartsDurationDonutChart>
					<div v-else class="w-full max-w-200">
						<ChartsDurationBarChart
							:categories="chartCategories"
							:height="doughnutSize"
							:hide-legend="hideChartLegend"
						/>
					</div>
				</div>
			</div>

			<div v-if="queryResults.Query.length > 0" class="mt-6">
				<CollapsibleTitle v-model:open="entriesPanelOpen" align="start" heading="h3">Every entry in the query</CollapsibleTitle>
				<UCollapsible :open="entriesPanelOpen" :unmount-on-hide="false">
					<template #content>
						<div class="flex flex-wrap items-start gap-x-8 gap-y-4 py-4">
							<UFormField label="Sort by" size="lg">
								<USelect v-model="sortBy" :items="sortOptions" class="w-60" />
							</UFormField>
							<UFormField label="Show" size="lg">
								<div class="flex flex-wrap gap-x-5 gap-y-2 pt-1.5">
									<UCheckbox v-model="displayOptions.description" label="Description" />
									<UCheckbox v-model="displayOptions.bucketName" label="Bucket name" />
									<UCheckbox v-model="displayOptions.startTime" label="Start time" />
									<UCheckbox v-model="displayOptions.startDate" label="Start date" />
									<UCheckbox v-model="displayOptions.endTime" label="End time" />
									<UCheckbox v-model="displayOptions.endDate" label="End date" />
									<UCheckbox v-model="displayOptions.tags" label="Tags" />
								</div>
							</UFormField>
						</div>
						<div class="flex flex-col gap-2">
							<EntryPill v-for="entry in sortedEntries" :key="entry.Id" :entry="pillFor(entry)" />
						</div>
					</template>
				</UCollapsible>
			</div>
		</section>
	</div>
</template>

<script setup lang="ts">
import type { FormError, FormSubmitEvent } from '@nuxt/ui';
import { DateTime } from 'luxon';
import type { Tag } from "~~/shared/types/service/Tag";
import type { Bucket } from "~~/shared/types/service/Bucket";
import type { QueryResultView } from "~~/shared/types/view/QueryResultView";
import type { EntryView } from "~~/shared/types/view/EntryView";
import type { ChartCategory } from "~~/shared/types/view/ChartCategory";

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

// Everything on this page — the range being edited, the times on each result,
// and the day/week/month buckets the chart groups into — is the account's
// timezone, matching the days the server grouped these entries into.
const {
	now: accountNow,
	fromSeconds: accountFromSeconds,
	whenLoaded: whenTimezoneLoaded,
} = useAccountTimezone();

const { width } = useWindowSize();
const doughnutSize = computed(() => (width.value > 768 ? 320 : 220));

const entriesPanelOpen = ref(false);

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

	// Same zone the range fields above are edited in, so a result and the editor
	// it opens agree about what time the entry is at.
	const dateTime = accountFromSeconds(seconds).setLocale("en-US");
	if (withDate && withTime) return dateTime.toLocaleString(DateTime.DATETIME_MED);
	if (withDate) return dateTime.toLocaleString(DateTime.DATE_MED);
	return dateTime.toLocaleString(DateTime.TIME_SIMPLE);
}

/** What a result row shows, given the "Show" checkboxes. */
function pillFor(entry: EntryView) {
	const description = displayOptions.description && entry.Description ? entry.Description : "";
	const bucketName = displayOptions.bucketName && entry.TimeBucketName ? entry.TimeBucketName : "";

	return {
		id: entry.Id,
		code: entry.TimeBucketCode ?? "",
		color: entry.TimeBucketColor ?? "#5f7a70",
		description: description || bucketName || (entry.TimeBucketCode ?? ""),
		// The bucket name drops to the second line only when a description holds the first.
		detail: description && bucketName ? bucketName : undefined,
		when: entryTimesLine(entry),
		duration: formatDuration(entry.EndTime - entry.StartTime) ?? "",
		tags: displayOptions.tags ? entry.Tags.map((tag) => ({ id: tag.Id, code: tag.Code, color: tag.Color })) : [],
	};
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

// The range fields are edited in the account's timezone (see InputTimestamp), so
// the default month has to be the account's month too — otherwise "this month"
// opens showing the browser month's boundary shifted by the offset between them.
function defaultRange() {
	return {
		startTime: accountNow().startOf("month").toSeconds(),
		endTime: accountNow().endOf("month").toSeconds(),
	};
}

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
	...defaultRange(),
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

/** The two result tiles are painted in the query's dominant bucket colour, lettered by contrast. */
const resultPaint = computed(() => {
	const paint = customColor.value ?? "#13a06e";
	return { backgroundColor: paint, color: textColorOn(paint) };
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
			// Grouped in the account's zone: a "day" here has to be the same day the
			// day view and goal calculations use, not the device's.
			const periodStart = accountFromSeconds(entry.StartTime).startOf(period).toSeconds();
			periodTotals.set(periodStart, (periodTotals.get(periodStart) ?? 0) + (entry.EndTime - entry.StartTime));
		}

		let sortedPeriods = Array.from(periodTotals.entries()).sort((a, b) => a[0] - b[0]);

		// The bar chart shows a slot for every period between the first and last entry, empty ones included,
		// so gaps in the data stay visible. The doughnut can't render a zero-size slice, so it skips them.
		if (chartType.value === "bar" && sortedPeriods.length > 1) {
			const lastPeriodStart = sortedPeriods[sortedPeriods.length - 1]![0];
			const filledPeriods: [number, number][] = [];
			for (
				// Stepped in the account's zone, so each step lands exactly on the
				// period starts computed above even across a DST change.
				let cursor = accountFromSeconds(sortedPeriods[0]![0]);
				cursor.toSeconds() <= lastPeriodStart;
				cursor = cursor.plus({ [period]: 1 })
			) {
				filledPeriods.push([cursor.toSeconds(), periodTotals.get(cursor.toSeconds()) ?? 0]);
			}
			sortedPeriods = filledPeriods;
		}

		const baseColor = customColor.value ?? "#888888";

		return sortedPeriods.map(([periodStart, seconds], index) => ({
			label: formatPeriodLabel(accountFromSeconds(periodStart), period),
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

const chartCategories = computed<ChartCategory[]>(() =>
	chartAggregates.value.map((entry) => ({
		Label: entry.label,
		Color: entry.value.color,
		Seconds: entry.value.value,
	}))
);

// The legend wraps onto multiple lines when needed; past this many chips even wrapping gets unwieldy, so hide it (tooltips still identify segments).
const hideChartLegend = computed(() => chartAggregates.value.length > 30);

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

	const storedQuery = sessionStorage.getItem("customQuery");
	if (storedQuery == null) {
		// Re-seeded here rather than trusted from setup, where the zone may still
		// have been in flight. Awaited rather than assumed to have landed by now:
		// the watcher on `formState` persists this range to sessionStorage, so a
		// browser-zone month seeded early would outlive the zone arriving.
		await whenTimezoneLoaded();
		Object.assign(formState, defaultRange());
	}
	else {
		const parsedFormstate = JSON.parse(storedQuery) as Schema;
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
