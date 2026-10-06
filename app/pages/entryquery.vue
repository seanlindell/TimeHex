<template>
	<div v-if="!loading">
		<PageHeader title="Entry query" description="Find entries by time, bucket, tag, duration or description, then chart what you found.">
			<template #actions>
				<UButton to="/entry" icon="i-lucide-plus" color="neutral" variant="outline" class="cursor-pointer">New entry</UButton>
			</template>
		</PageHeader>

		<UForm :validate="validate" :state="formState" class="mt-6 surface p-5 md:p-6" @submit="onSubmit">
			<div class="grid gap-5 md:grid-cols-2">
				<UFormField label="From" name="startTime">
					<InputTimestamp v-model="formState.startTime" />
				</UFormField>
				<UFormField label="To" name="endTime">
					<InputTimestamp v-model="formState.endTime" />
				</UFormField>
				<UFormField label="Minimum duration" name="minDuration">
					<InputDuration v-model="formState.minDuration" />
				</UFormField>
				<UFormField label="Maximum duration" name="maxDuration">
					<InputDuration v-model="formState.maxDuration" />
				</UFormField>
				<UFormField label="Description contains" name="description" class="md:col-span-2">
					<UInput v-model="formState.description" />
				</UFormField>
				<UFormField label="Buckets" name="buckets">
					<USelect v-model="formState.timeBucketIds" :items="buckets" :multiple="true" value-key="Id" label-key="Name" placeholder="Any bucket" />
				</UFormField>
				<div class="flex items-end pb-2">
					<UCheckbox v-model="includeDeletedBuckets" label="Include deleted buckets" />
				</div>
				<template v-if="activeTags.length > 0">
					<UFormField label="Tags" name="tags">
						<USelect v-model="formState.tagIds" :multiple="true" :items="activeTags" value-key="Id" label-key="Name" placeholder="Any tag" />
					</UFormField>
					<UFormField label="Match" name="matchRule">
						<USelect v-model="formState.matchRule" :items="matchRuleOptions" />
					</UFormField>
				</template>
			</div>
			<div class="mt-5">
				<UButton :loading="submitting" class="cursor-pointer" type="submit" icon="i-lucide-search">Run query</UButton>
			</div>
		</UForm>

		<section v-if="queryResults != null" class="mt-6" aria-labelledby="results-heading">
			<div class="surface p-5 md:p-6">
				<div class="flex flex-wrap items-end justify-between gap-4">
					<div>
						<h2 id="results-heading" class="text-sm font-medium text-muted">Results</h2>
						<p class="display text-3xl font-semibold text-highlighted">{{ queryResults.FormattedDuration }}</p>
						<p class="text-sm text-muted">across {{ queryResults.EntryCount === 1 ? "1 entry" : `${queryResults.EntryCount} entries` }}</p>
					</div>
					<div v-if="queryResults.Query.length > 0" class="flex flex-wrap gap-3">
						<UFormField label="Chart">
							<USelect v-model="chartType" :items="chartTypeOptions" class="w-36" />
						</UFormField>
						<UFormField label="Group by">
							<USelect v-model="chartGroupBy" :items="chartGroupByOptions" class="w-36" />
						</UFormField>
					</div>
				</div>
				<div v-if="queryResults.Query.length > 0" class="mt-6 flex justify-center">
					<ChartsDurationDonutChart
						v-if="chartType === 'donut'"
						:categories="chartCategories"
						:size="doughnutSize"
						:arc-width="36"
						:hide-legend="hideChartLegend"
					>
						<div v-if="doughnutSize > 300" class="text-center text-sm text-muted">
							{{ chartGroupLabels[chartGroupBy] }}
						</div>
					</ChartsDurationDonutChart>
					<div v-else class="w-full max-w-3xl">
						<ChartsDurationBarChart
							:categories="chartCategories"
							:height="doughnutSize"
							:hide-legend="hideChartLegend"
						/>
					</div>
				</div>
			</div>

			<div class="mt-5 surface p-5 md:p-6">
				<CollapsibleTitle v-model:open="entriesPanelOpen">Entries ({{ queryResults.Query.length }})</CollapsibleTitle>
				<UCollapsible :open="entriesPanelOpen" :unmount-on-hide="false">
					<template #content>
						<div class="mt-4 flex flex-wrap items-start gap-x-8 gap-y-4">
							<UFormField label="Sort by">
								<USelect v-model="sortBy" :items="sortOptions" class="w-56" />
							</UFormField>
							<fieldset>
								<legend class="mb-1.5 text-sm font-medium text-highlighted">Show</legend>
								<div class="flex flex-wrap gap-x-4 gap-y-2">
									<UCheckbox v-model="displayOptions.description" label="Description" />
									<UCheckbox v-model="displayOptions.bucketName" label="Bucket name" />
									<UCheckbox v-model="displayOptions.startTime" label="Start time" />
									<UCheckbox v-model="displayOptions.startDate" label="Start date" />
									<UCheckbox v-model="displayOptions.endTime" label="End time" />
									<UCheckbox v-model="displayOptions.endDate" label="End date" />
									<UCheckbox v-model="displayOptions.tags" label="Tags" />
								</div>
							</fieldset>
						</div>
						<div class="mt-4 divide-y divide-muted">
							<NuxtLink
								v-for="entry in sortedEntries"
								:key="entry.Id"
								:to="`/entry/${entry.Id}`"
								class="grid grid-cols-[auto_3rem_minmax(0,1fr)_auto] items-center gap-3 -mx-2 rounded-md px-2 py-2.5 transition-colors motion-reduce:transition-none hover:bg-elevated focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
								:aria-label="`${entry.TimeBucketCode ?? ''} ${entry.Description || entry.TimeBucketName || ''}, ${formatHoursMinutes(entry.EndTime - entry.StartTime)}`"
							>
								<span class="w-2 self-stretch rounded-full" :style="{ backgroundColor: entry.TimeBucketColor ?? 'var(--ui-text-dimmed)' }" aria-hidden="true" />
								<span class="display truncate text-base font-semibold" :style="{ color: entry.TimeBucketColor ?? undefined }" aria-hidden="true">{{ entry.TimeBucketCode }}</span>
								<span class="min-w-0" aria-hidden="true">
									<span class="block truncate text-sm font-medium text-highlighted">
										<template v-if="displayOptions.description && entry.Description">{{ entry.Description }}</template>
										<template v-else-if="displayOptions.bucketName">{{ entry.TimeBucketName }}</template>
										<template v-else>&nbsp;</template>
									</span>
									<span class="flex flex-wrap items-center gap-x-2 text-xs text-muted">
										<span v-if="displayOptions.bucketName && displayOptions.description && entry.Description && entry.TimeBucketName">{{ entry.TimeBucketName }}</span>
										<span v-if="entryTimesLine(entry)" class="tabular-nums">{{ entryTimesLine(entry) }}</span>
										<template v-if="displayOptions.tags">
											<span v-for="tag in entry.Tags" :key="tag.Id" class="inline-flex items-center gap-0.5 font-semibold" :style="{ color: tag.Color }">
												<UIcon name="i-lucide-tag" class="size-3" aria-hidden="true" />{{ tag.Code }}
											</span>
										</template>
									</span>
								</span>
								<span class="text-sm tabular-nums text-highlighted" aria-hidden="true">{{ formatHoursMinutes(entry.EndTime - entry.StartTime) }}</span>
							</NuxtLink>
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
	{ label: "Newest first", value: "start_desc" },
	{ label: "Oldest first", value: "start_asc" },
	{ label: "Longest first", value: "duration_desc" },
	{ label: "Shortest first", value: "duration_asc" },
	{ label: "Bucket name", value: "bucket_name" },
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

function entryTimesLine(entry: EntryView) {
	const start = formatEntryTimestamp(entry.StartTime, displayOptions.startDate, displayOptions.startTime);
	const end = formatEntryTimestamp(entry.EndTime, displayOptions.endDate, displayOptions.endTime);

	if (start && end) return `${start} → ${end}`;
	return start || end;
}

const matchRuleOptions = [
	{ label: "Bucket matches, or all tags do", value: "bucket_or_all_tags" },
	{ label: "Bucket matches, or any tag does", value: "bucket_or_any_tags" },
	{ label: "Bucket matches, and all tags do", value: "bucket_and_all_tags" },
	{ label: "Bucket matches, and any tag does", value: "bucket_and_any_tags" },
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
