<template>
	<div v-if="!loading">
		<PageHeader title="Entry Query" description="Find entries by time, length, bucket, tag or words, and add them up.">
			<UButton size="lg" color="neutral" variant="outline" class="cursor-pointer" icon="i-lucide-plus" @click="() => { navigateTo('/entry') }">Create Manual Entry</UButton>
		</PageHeader>

		<UForm
			:validate="validate"
			:state="formState"
			class="panel overflow-hidden"
			@keydown.backspace.capture="invalidatePendingReset"
			@submit="onSubmit"
		>
			<div class="p-4 sm:p-6 space-y-5">
				<div :key="rangeRevision" class="flex flex-wrap items-start gap-x-8 gap-y-5">
					<UFormField label="Start Time" name="startTime" size="lg" class="min-w-0">
						<InputTimestamp v-model:invalid="startInvalid" :model-value="formState.startTime" @update:model-value="editRangeBound('startTime', $event)" />
					</UFormField>
					<UFormField label="End Time" name="endTime" size="lg" class="min-w-0">
						<InputTimestamp v-model:invalid="endInvalid" :model-value="formState.endTime" @update:model-value="editRangeBound('endTime', $event)" />
					</UFormField>
				</div>

				<div class="pt-5 border-t border-default space-y-5">
					<div class="flex flex-wrap items-start gap-x-8 gap-y-5">
						<UFormField label="Min Duration" name="minDuration" hint="hh:mm:ss" size="lg">
							<InputDuration v-model="formState.minDuration" />
						</UFormField>
						<UFormField label="Max Duration" name="maxDuration" :hint="formState.maxDuration !== null ? 'hh:mm:ss' : undefined" size="lg">
							<div class="flex flex-wrap gap-1.5 items-center">
								<template v-if="formState.maxDuration !== null">
									<InputDuration v-model="formState.maxDuration" />
									<UButton
										class="cursor-pointer"
										color="neutral"
										variant="ghost"
										icon="i-lucide-x"
										size="xl"
										aria-label="Remove max duration"
										@click="formState.maxDuration = null"
									/>
								</template>
								<UButton
									v-else
									variant="outline"
									color="neutral"
									size="xl"
									class="cursor-pointer"
									icon="i-lucide-plus"
									@click="enableMaxDuration"
								>No maximum</UButton>
							</div>
						</UFormField>
						<UFormField label="Description" name="description" size="lg" class="w-full sm:flex-1 sm:min-w-60">
							<UInput v-model="formState.description" size="xl" class="w-full" />
						</UFormField>
					</div>
				</div>

				<div class="pt-5 border-t border-default space-y-5">
					<div class="flex flex-wrap items-start gap-x-8 gap-y-4">
						<UFormField label="Buckets" name="buckets" size="lg" class="w-full md:flex-1 md:max-w-lg min-w-0">
							<USelect v-model="formState.timeBucketIds" :items="buckets" :multiple="true" value-key="Id" label-key="Name" size="xl" placeholder="Any bucket" class="w-full" />
						</UFormField>
						<UCheckbox v-model="includeDeletedBuckets" size="lg" label="Include Deleted Buckets" class="md:mt-9" />
					</div>
					<div v-if="activeTags.length > 0" class="flex flex-wrap items-start gap-x-8 gap-y-5">
						<UFormField label="Tags" name="tags" size="lg" class="w-full sm:w-72 min-w-0">
							<USelect v-model="formState.tagIds" :multiple="true" :items="activeTags" value-key="Id" label-key="Name" size="xl" placeholder="Any tag" class="w-full" />
						</UFormField>
						<UFormField label="Matching Rules" name="matchRule" size="lg" class="w-full sm:w-72 min-w-0">
							<USelect v-model="formState.matchRule" :items="matchRuleOptions" size="xl" class="w-full" />
						</UFormField>
					</div>
				</div>
			</div>

			<div class="flex flex-wrap items-center gap-3 px-4 sm:px-6 py-4 bg-(--th-shell) border-t border-default">
				<UButton :loading="submitting" size="lg" class="cursor-pointer px-5" :disabled="invalidTimes" type="submit" icon="i-lucide-search">Query</UButton>
				<UButton :loading="resetting" size="lg" variant="outline" color="neutral" class="cursor-pointer" type="button" icon="i-lucide-rotate-ccw" @click="resetFilters">Reset</UButton>
			</div>
		</UForm>

		<section v-if="queryResults != null" aria-labelledby="query-results" class="panel mt-6 overflow-hidden">
			<div class="p-4 sm:p-6 space-y-6">
				<div class="flex flex-wrap items-center justify-between gap-x-8 gap-y-4">
					<h2 id="query-results" class="display text-2xl text-highlighted">Query Results</h2>
					<div class="flex flex-wrap items-center gap-x-6 gap-y-2 rounded-xl bg-(--th-shell) border border-default px-4 py-2.5 text-sm text-muted tabular-nums">
						<div>Total Entries: <strong class="display text-xl text-highlighted ml-1">{{ queryResults.EntryCount }}</strong></div>
						<div>Total Duration: <strong class="display text-xl text-highlighted ml-1">{{ queryResults.FormattedDuration }}</strong></div>
					</div>
				</div>

				<p v-if="!queryResults.EntryCount" class="text-sm text-muted">
					No entries match these filters. Try a wider date range or reset the filters.
				</p>

				<div v-if="queryResults.Query.length > 0" class="flex flex-wrap gap-x-6 gap-y-4">
					<UFormField label="Chart Type" size="lg">
						<USelect v-model="chartType" :items="chartTypeOptions" class="w-48" />
					</UFormField>
					<UFormField label="Group Data By" size="lg">
						<USelect v-model="chartGroupBy" :items="chartGroupByOptions" class="w-48" />
					</UFormField>
				</div>

				<!-- Side by side where the panel has the room; the bar chart, whose bars need the width, takes the larger part. -->
				<div v-if="queryResults.Query.length > 0" class="@container">
					<div class="grid gap-x-10 gap-y-4 items-start" :class="chartType === 'donut' ? '@min-[44rem]:grid-cols-[22rem_minmax(0,1fr)]' : '@min-[44rem]:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]'">
						<QueryResultChart class="min-w-0" :type="chartType" :categories="chartCategories" :label="chartGroupLabels[chartGroupBy]" />
						<QueryTotals :key="`${answeredQueries}-${chartGroupBy}`" :categories="chartTotals" :unit="chartGroupBy" :total="queryDuration" />
					</div>
				</div>

				<div class="pt-4 border-t border-default">
					<CollapsibleTitle v-model:open="entriesPanelOpen" heading="h3">All Entries in Query</CollapsibleTitle>
					<UCollapsible :open="entriesPanelOpen">
						<template #content>
							<div class="flex flex-wrap items-center gap-x-8 gap-y-4 mt-4 mb-4">
								<UFormField label="Sort By" size="lg" class="w-full sm:w-auto min-w-0">
									<USelect v-model="sortBy" :items="sortOptions" class="w-full sm:w-68" />
								</UFormField>
								<UFormField label="Show" size="lg">
									<div class="flex flex-wrap gap-x-5 gap-y-2">
										<UCheckbox v-model="displayOptions.description" label="Description" size="lg" />
										<UCheckbox v-model="displayOptions.bucketName" label="Bucket Name" size="lg" />
										<UCheckbox v-model="displayOptions.startTime" label="Start Time" size="lg" />
										<UCheckbox v-model="displayOptions.startDate" label="Start Date" size="lg" />
										<UCheckbox v-model="displayOptions.endTime" label="End Time" size="lg" />
										<UCheckbox v-model="displayOptions.endDate" label="End Date" size="lg" />
										<UCheckbox v-model="displayOptions.tags" label="Tags" size="lg" />
									</div>
								</UFormField>
							</div>
							<nav v-if="pageCount > 1" aria-label="Entry pages" class="flex flex-wrap items-center justify-center gap-3 my-4">
								<UButton variant="outline" :disabled="entryPage === 1" @click="entryPage--">Previous</UButton>
								<span class="text-sm text-muted tabular-nums" aria-live="polite">Page {{ entryPage }} of {{ pageCount }}</span>
								<UButton variant="outline" :disabled="entryPage === pageCount" @click="entryPage++">Next</UButton>
							</nav>
							<div class="grid gap-3 sm:grid-cols-[repeat(auto-fill,minmax(17rem,1fr))]">
								<NuxtLink
									v-for="entry in pageEntries"
									:key="entry.Id"
									:to="`/entry/${entry.Id}`"
									class="flex flex-col gap-2 min-w-0 p-3.5 rounded-2xl border border-default bg-default hover:bg-elevated transition-colors motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
								>
									<div class="flex items-center justify-between gap-3">
										<BucketCode :code="entry.TimeBucketCode ?? ''" :color="entry.TimeBucketColor ?? 'currentColor'" size="sm" />{{ " " }}
										<span class="display text-lg text-highlighted tabular-nums">{{ formatDuration(entry.EndTime - entry.StartTime) }}</span>
									</div>{{ " " }}
									<div v-if="displayOptions.bucketName && entry.TimeBucketName" class="text-sm text-muted wrap-anywhere">{{ entry.TimeBucketName }}</div>{{ " " }}
									<div v-if="displayOptions.description && entry.Description" class="font-semibold text-highlighted leading-snug wrap-anywhere">{{ entry.Description }}</div>{{ " " }}
									<div v-if="entryTimesLine(entry)" class="text-sm text-muted tabular-nums">{{ entryTimesLine(entry) }}</div>
									<div v-if="displayOptions.tags && entry.Tags.length" class="flex flex-wrap gap-1">
										<TagChip v-for="tag in entry.Tags" :key="tag.Id" :color="tag.Color">{{ tag.Code }}</TagChip>
									</div>
								</NuxtLink>
							</div>
						</template>
					</UCollapsible>
				</div>
			</div>
		</section>
	</div>
	<h1 v-else class="sr-only">Loading Entry Query</h1>
</template>

<script setup lang="ts">
import type { FormError, FormSubmitEvent } from '@nuxt/ui';
import { DateTime } from 'luxon';
import { formatClock } from "~~/shared/utils/clockFormat";
import type { Tag } from "~~/shared/types/service/Tag";
import type { Bucket } from "~~/shared/types/service/Bucket";
import type { QueryResultView } from "~~/shared/types/view/QueryResultView";
import type { QueryRangeView } from "~~/shared/types/view/QueryRangeView";
import type { EntryView } from "~~/shared/types/view/EntryView";
import type { ChartCategory } from "~~/shared/types/view/ChartCategory";
import {
	DEFAULT_ENTRY_QUERY_MAX_DURATION,
	DEFAULT_ENTRY_QUERY_MIN_DURATION,
	MAX_DURATION_PICKER_SECONDS,
	buildStoredCustomQuery,
	defaultEntryQueryRange,
	parseStoredCustomQuery,
	type EntryQueryFormState,
	type EntryQueryRange,
	type QueryRangeMode,
} from "~/utils/entryQueryDefaults";

const includeDeletedBuckets = ref(false);
useHead({ title: "Entry Query" });
watch(includeDeletedBuckets, (newValue: boolean) => {
	if (loading.value) return;
	invalidatePendingReset();
	sessionStorage.setItem("includeDeletedBucketsInCustomQuery", newValue.toString());
	if (!newValue && formState.timeBucketIds != null) {
		formState.timeBucketIds = formState.timeBucketIds.filter((bucket) => activeBuckets.value.some((activeBucket) => activeBucket.Id === bucket));
	}
}, { flush: "sync" });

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
const queryResults = shallowRef<QueryResultView | null>(null);

const submitting = ref(false);
const resetting = ref(false);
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
const { hourCycle } = useClockFormat();

// The chart brings the chart engine, the largest file in the app, and this page
// shows none until a query has results. So the form does not wait for it: it
// loads right after the page is ready. If the results come first all the same, a
// box the size of the donut holds its place. `suspensible: false` is what lets
// that box and the message show: Nuxt wraps every page in a <Suspense>, and Vue
// leaves both out inside one.
const loadChart = () => import("~/components/QueryResultChart.vue");
const QueryResultChart = defineAsyncComponent({
	loader: loadChart,
	suspensible: false,
	delay: 0,
	loadingComponent: () =>
		h("div", { class: "flex justify-center p-3" }, [
			h("div", { class: "aspect-square w-[150px] md:w-[325px] max-w-full min-w-[150px]" }),
		]),
	errorComponent: () =>
		h("p", { role: "alert", class: "text-error text-center p-3" }, "Couldn't load the chart. Reload the page to try again."),
});
// Only a head start, so a failure here is ignored: the chart asks for the file
// again when the first results show it. If that fails too, the message above
// stays until the page is reloaded.
onNuxtReady(() => void loadChart().catch(() => {}), { timeout: 2000 });

const entriesPanelOpen = ref(false);
const entriesPerPage = 50;
const entryPage = ref(1);
const pageCount = computed(() => Math.ceil((queryResults.value?.Query.length ?? 0) / entriesPerPage));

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
	entryPage.value = 1;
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

const pageEntries = computed(() => {
	const start = (entryPage.value - 1) * entriesPerPage;
	return sortedEntries.value.slice(start, start + entriesPerPage);
});

function formatEntryTimestamp(seconds: number, withDate: boolean, withTime: boolean) {
	if (!withDate && !withTime) return "";

	// Same zone the range fields above are edited in, so a result and the editor
	// it opens agree about what time the entry is at.
	const dateTime = accountFromSeconds(seconds);
	if (!withTime) return dateTime.setLocale("en-US").toLocaleString(DateTime.DATE_MED);
	return formatClock(dateTime, hourCycle("h12"), { date: withDate ? "LLL d, yyyy" : undefined });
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

// Track which dates are still browser estimates so editing one bound during
// an outage cannot save the other, untouched estimate as an explicit date.
type RangeBound = keyof EntryQueryRange;
const fallbackBounds = new Set<RangeBound>(["startTime", "endTime"]);
let rangeMode: QueryRangeMode = "current_month";
let applyingReset = false;
let formInteractionVersion = 0;

// A cleared date/time segment may not emit an updated model. Backspace still
// counts as an edit while Reset is waiting.
function invalidatePendingReset() {
	formInteractionVersion++;
}

onBeforeUnmount(invalidatePendingReset);

async function fetchDefaultRange() {
	try {
		const { StartTime, EndTime } = await $fetch<QueryRangeView>("/api/query/default-range");
		return { range: { startTime: StartTime, endTime: EndTime }, isFallback: false };
	}
	catch {
		return { range: defaultEntryQueryRange(accountNow()), isFallback: true };
	}
}

const rangeRevision = ref(0);
function applyDefaultRange({ range, isFallback }: Awaited<ReturnType<typeof fetchDefaultRange>>) {
	rangeRevision.value++;
	fallbackBounds.clear();
	if (isFallback) {
		fallbackBounds.add("startTime");
		fallbackBounds.add("endTime");
	}
	rangeMode = "current_month";
	Object.assign(formState, range);
}

const defaultFilters = () => ({
	description: undefined,
	timeBucketIds: undefined,
	minDuration: DEFAULT_ENTRY_QUERY_MIN_DURATION,
	maxDuration: DEFAULT_ENTRY_QUERY_MAX_DURATION,
	tagIds: [],
	matchRule: "bucket_or_all_tags",
});

const formState = reactive<EntryQueryFormState>({
	...defaultEntryQueryRange(accountNow()),
	...defaultFilters(),
});

function editRangeBound(bound: RangeBound, value: number) {
	if (formState[bound] === value) return;
	fallbackBounds.delete(bound);
	rangeMode = fallbackBounds.size === 0 ? "custom" : "current_month";
	formState[bound] = value;
}

function saveQuery() {
	sessionStorage.setItem("customQuery", JSON.stringify(buildStoredCustomQuery(formState, rangeMode)));
}

function enableMaxDuration() {
	formState.maxDuration = Math.min(Math.max(formState.minDuration, 3600), MAX_DURATION_PICKER_SECONDS);
}

async function resetFilters() {
	if (resetting.value) return;
	const startedVersion = formInteractionVersion;
	const freshRange = await run(fetchDefaultRange, {
		pending: resetting,
		errorTitle: "Couldn't reset query filters",
	});
	if (!freshRange || formInteractionVersion !== startedVersion) return;

	applyingReset = true;
	try {
		applyDefaultRange(freshRange);
		Object.assign(formState, defaultFilters());
		saveQuery();
	}
	finally {
		applyingReset = false;
	}
}

const startInvalid = ref(false);
const endInvalid = ref(false);
const invalidTimes = computed(() => startInvalid.value || endInvalid.value);

type Schema = typeof formState

function validate(state: Partial<Schema>): FormError[] {
	const errors = validateTimeRange(state);
	if (state.maxDuration != null && state.minDuration != null && state.minDuration > state.maxDuration) {
		errors.push(
			{ name: "minDuration", message: "Min duration cannot exceed max duration" },
			{ name: "maxDuration", message: "Max duration cannot be less than min duration" },
		);
	}
	return errors;
}

// The filters of the query on screen. A write made over the page (the header
// timer, Quick entry) reruns that query, not the form's unsubmitted edits.
let shownQuery: Record<string, unknown> | null = null;
// The newest query asked for, until it answers: a refresh while it is in
// flight reruns it rather than the one on screen.
let requestedQuery: Record<string, unknown> | null = null;
// Only the newest request's answer is shown.
let queryGeneration = 0;
// How many of the form's queries were answered. Each starts with the short list
// of totals again, while a refresh of the one on screen leaves it as it is.
const answeredQueries = ref(0);

/** Whether the query's answer was shown, it failed, or a newer one overtook it. */
type QueryOutcome = "shown" | "failed" | "superseded";

async function runQuery(params: Record<string, unknown>, fromForm = false): Promise<QueryOutcome> {
	const mine = ++queryGeneration;
	requestedQuery = params;
	// Loading until the newest request settles, not the first one to finish.
	submitting.value = true;
	const response = await run(
		() => $fetch<QueryResultView>("/api/query/custom", { method: "GET", params }),
		{ errorTitle: "Couldn't run query" }
	);
	if (mine !== queryGeneration) return "superseded";
	submitting.value = false;
	requestedQuery = null;

	// The filters are remembered with the results they produced: a failed
	// query leaves the last results on screen, and a refresh reruns those.
	if (!response) return "failed";
	entryPage.value = 1;
	if (fromForm) answeredQueries.value++;
	queryResults.value = response;
	shownQuery = params;
	return "shown";
}

async function onSubmit(event: FormSubmitEvent<Schema>) {
	if (invalidTimes.value) return;
	invalidatePendingReset();
	entriesPanelOpen.value = false;

	await runQuery({
		start: Math.floor(event.data.startTime),
		end: Math.floor(event.data.endTime),
		bucketIds: event.data.timeBucketIds,
		description: event.data.description || undefined,
		minDuration: event.data.minDuration,
		maxDuration: event.data.maxDuration ?? undefined,
		tagIds: event.data.tagIds,
		matchRule: event.data.matchRule
	}, true);
}

const refreshed = useDataRefreshSignal();
watch(refreshed, async () => {
	// A query in flight is rerun first. If that fails, the results on screen
	// still predate the write, so their own query is rerun, unless a newer
	// query has started meanwhile.
	const pending = requestedQuery;
	if (pending && (await runQuery(pending)) !== "failed") return;
	if (shownQuery && requestedQuery === null) await runQuery(shownQuery);
});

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

/** Color of the most common bucket in the results (most entries; total duration breaks ties). The time groupings shade it. */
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
const chartAggregates = computed<{ label: string; value: { value: number; color: string; name?: string } }[]>(() => {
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

	const aggregatedMap = new Map<string, { value: number; color: string; name?: string }>();
	const addSeconds = (label: string, color: string, seconds: number, name?: string | null) => {
		const currentValue = aggregatedMap.get(label) || { value: 0, color, name: name ?? undefined };
		currentValue.value += seconds;
		// A code can be shared, by a deleted bucket and its successor say: then neither name stands for both.
		if (currentValue.name !== (name ?? undefined)) currentValue.name = undefined;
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
					addSeconds(tag.Code, tag.Color, seconds, tag.Name);
				}
			}
		}
		else {
			addSeconds(entry.TimeBucketCode ?? "", entry.TimeBucketColor ?? "#FFFFFF", seconds, entry.TimeBucketName);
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
		Name: entry.value.name,
		Color: entry.value.color,
		Seconds: entry.value.value,
	}))
);

/** The rows beside the chart: the same categories, without the bar chart's empty periods. */
const chartTotals = computed(() => chartCategories.value.filter((category) => category.Seconds > 0));
const queryDuration = computed(() => (queryResults.value?.Query ?? []).reduce((sum, entry) => sum + entry.EndTime - entry.StartTime, 0));

watch(formState, () => {
	if (loading.value || applyingReset) return;
	invalidatePendingReset();
	saveQuery();
}, { flush: "sync" });

onMounted(() => run(async () => {
	const [fetchedActiveBuckets, fetchedDeletedBuckets, fetchedTags] = await Promise.all([
		$fetch<Bucket[]>("/api/bucket/all"),
		$fetch<Bucket[]>("/api/bucket/alldeleted"),
		$fetch<Tag[]>("/api/tag/all"),
		whenTimezoneLoaded(),
	]);
	activeBuckets.value = fetchedActiveBuckets;
	deletedBuckets.value = fetchedDeletedBuckets;
	activeTags.value = fetchedTags;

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

	const rawStoredQuery = sessionStorage.getItem("customQuery");
	const restored = parseStoredCustomQuery(rawStoredQuery);
	if (rawStoredQuery != null && restored == null) {
		// Discard unversioned pre-upgrade (or corrupt) storage cleanly instead of
		// heuristically guessing whether old timestamps/caps were defaults.
		sessionStorage.removeItem("customQuery");
	}

	if (restored?.rangeMode === "custom") {
		fallbackBounds.clear();
		rangeMode = restored.rangeMode;
		formState.startTime = restored.startTime;
		formState.endTime = restored.endTime;
	}
	else {
		applyDefaultRange(await fetchDefaultRange());
	}

	if (restored) {
		formState.timeBucketIds = restored.timeBucketIds;
		formState.description = restored.description;
		formState.minDuration = restored.minDuration;
		formState.maxDuration = restored.maxDuration;

		// Keep deleted buckets visible when a restored query filters by one.
		if (formState.timeBucketIds != null) {
			const deletedIds = new Set(deletedBuckets.value.map((bucket) => bucket.Id));
			if (formState.timeBucketIds.some((id) => deletedIds.has(id))) {
				includeDeletedBuckets.value = true;
			}
		}

		formState.tagIds = restored.tagIds.filter((tag) => activeTags.value.some((activeTag) => activeTag.Id === tag));
		if (matchRuleOptions.some((option) => option.value === restored.matchRule)) {
			formState.matchRule = restored.matchRule;
		}
	}
}, { pending: loading, errorTitle: "Couldn't load custom query" }));

</script>
