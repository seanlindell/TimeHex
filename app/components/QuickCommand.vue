<template>
	<UModal
		v-model:open="open"
		title="Quick entry"
		description="Log time, control your timer, or go to a page. Preview the action before pressing Enter."
		:ui="{ content: 'sm:max-w-2xl' }"
		@after:leave="returnFocus"
	>
		<template #body>
			<form class="flex flex-col gap-4" @submit.prevent="submit">
				<UFormField
					label="Command"
					help="WRK 2h yesterday 3pm #FOC note · start WRK · MTG 10m ago · stop · go month"
				>
					<UInput
						ref="input"
						v-model="text"
						class="w-full"
						size="xl"
						autofocus
						autocomplete="off"
						:spellcheck="false"
						role="combobox"
						aria-autocomplete="list"
						:aria-expanded="suggestions.length > 0"
						:aria-controls="suggestions.length ? listId : undefined"
						:aria-activedescendant="
							active >= 0 && suggestions[active]
								? `${listId}-${active}`
								: undefined
						"
						:disabled="pending || loading"
						@keydown="onKeydown"
					/>
				</UFormField>
				<div v-if="loading" role="status" class="text-muted">
					Loading buckets, tags and account timezone…
				</div>
				<div v-else-if="loadError" role="alert" class="text-error">
					{{ loadError }}
					<UButton variant="link" @click="loadContext">Retry</UButton>
				</div>
				<template v-else>
					<div
						v-if="result.Ok"
						role="status"
						class="rounded-xl border border-primary bg-primary/8 p-3 text-sm font-semibold text-highlighted break-words"
					>
						{{ preview }}
					</div>
					<div v-else-if="text.trim()" role="alert" class="text-error text-sm">
						{{ result.Errors.join(" ") }}
					</div>
					<div v-if="actionError" role="alert" class="text-error text-sm">
						{{ actionError }}
					</div>
					<div
						v-if="suggestions.length"
						:id="listId"
						role="listbox"
						aria-label="Command suggestions"
						class="max-h-52 overflow-auto rounded-xl border border-default p-1"
					>
						<UButton
							v-for="(item, index) in suggestions"
							:id="`${listId}-${index}`"
							:key="item.label"
							role="option"
							:aria-selected="active === index"
							:class="active === index ? 'bg-elevated' : ''"
							color="neutral"
							variant="ghost"
							class="w-full justify-start"
							tabindex="-1"
							@mousedown.prevent
							@click="choose(index)"
							>{{ item.label }}</UButton
						>
					</div>
					<p class="text-xs text-muted">
						↑↓ to choose · Tab to insert · Enter to execute · Escape to close.
						Names with spaces can be quoted. Times use {{ timezone }}.
					</p>
				</template>
				<div class="flex justify-end gap-2">
					<UButton color="neutral" variant="outline" @click="open = false"
						>Cancel</UButton
					>
					<UButton
						type="submit"
						:disabled="loading || !!loadError || !result.Ok"
						:loading="pending"
						icon="i-lucide-command"
						>Execute</UButton
					>
				</div>
			</form>
		</template>
	</UModal>
</template>

<script setup lang="ts">
import type { Bucket } from "~~/shared/types/service/Bucket";
import type { Tag } from "~~/shared/types/service/Tag";
import type { CurrentFlowView } from "~~/shared/types/view/CurrentFlowView";
import type { IActionResult } from "~~/shared/types/view/interfaces/IActionResult";
import {
	parseQuickEntry,
	quickPages,
	quoteToken,
	uniqueSpelling,
} from "~~/shared/utils/quickEntry/parseQuickEntry";
import { describeIntent } from "~~/shared/utils/quickEntry/describeIntent";
import { quickCommandRequest } from "~/utils/quickCommandRequest";

const { open, takeOpener } = useQuickCommand();
const { timezone, refresh: refreshTimezone } = useAccountTimezone();
const { hourCycle } = useClockFormat();
const { run, notifySuccess, notifyError } = useApi();
const text = ref("");
const buckets = ref<Bucket[]>([]);
const tags = ref<Tag[]>([]);
const flow = ref<CurrentFlowView | null>(null);
const loading = ref(false);
const loadError = ref("");
const actionError = ref("");
const pending = ref(false);
const active = ref(-1);
const input = useTemplateRef("input");
const listId = useId();
let serverClock: { seconds: number; receivedAt: number } | null = null;
function readServerSeconds() {
	return serverClock == null
		? Number.NaN
		: serverClock.seconds + Math.floor((performance.now() - serverClock.receivedAt) / 1000);
}
const now = useNowSeconds(open, readServerSeconds);
let opener: HTMLElement | null = null;
let session = 0;
let contextLoad = 0;

async function loadContext() {
	const load = ++contextLoad;
	loading.value = true;
	loadError.value = "";
	const loaded = await run(async () => {
		const [bucketList, tagList, current] = await Promise.all([
			$fetch<Bucket[]>("/api/bucket/all"),
			$fetch<Tag[]>("/api/tag/all"),
			$fetch<CurrentFlowView & { ServerTime: number }>("/api/flow/current").then((flow) => ({
				flow,
				receivedAt: performance.now(),
			})),
			refreshTimezone(),
		]);
		if (load !== contextLoad) return true;
		buckets.value = bucketList.filter((bucket) => !bucket.Deleted);
		tags.value = tagList;
		flow.value = current.flow;
		// Anchor elapsed time at receipt so network latency cannot advance
		// the preview beyond the server's clock.
		serverClock = { seconds: current.flow.ServerTime, receivedAt: current.receivedAt };
		now.value = readServerSeconds();
		return true;
	});
	if (load !== contextLoad) return;
	if (!loaded || !timezone.value)
		loadError.value = "Couldn't load command context. Reopen Quick entry to try again.";
	loading.value = false;
	await nextTick();
	if (open.value) input.value?.inputRef?.focus();
}
watch(open, (value) => {
	if (!value) return;
	session++;
	opener =
		takeOpener() ??
		(document.activeElement instanceof HTMLElement
			? document.activeElement
			: null);
	text.value = "";
	actionError.value = "";
	active.value = -1;
	void loadContext();
});
function returnFocus() {
	if (opener?.isConnected) opener.focus();
}
watch(text, () => {
	active.value = -1;
	actionError.value = "";
});

const result = computed(() =>
	parseQuickEntry(text.value, {
		buckets: buckets.value,
		tags: tags.value,
		zone: timezone.value ?? "",
		now: now.value,
		runningFlow:
			flow.value?.IsRunning && flow.value.StartTime != null
				? { StartTime: flow.value.StartTime }
				: null,
	}),
);
const preview = computed(() =>
	result.value.Ok ? describeIntent(result.value.Intent, timezone.value!, now.value, hourCycle("h23")) : "",
);

const suggestions = computed(() => {
	if (loading.value || loadError.value) return [];
	const query = text.value.trimStart();
	const last = query.split(/\s+/).at(-1) ?? "";
	if (last.startsWith("#"))
		return tags.value
			.filter((tag) =>
				`${tag.Code} ${tag.Name}`
					.toLowerCase()
					.includes(last.slice(1).toLowerCase()),
			)
			.slice(0, 8)
			.map((tag) => ({
				label: `#${tag.Code} · ${tag.Name}`,
				// After “#” a tag is one word. With no spelling that reads back
				// as this tag alone, the code gets the parser's ambiguity error.
				value:
					query.slice(0, -last.length) +
					`#${uniqueSpelling(tag, tags.value, (value) => !/\s/.test(value)) ?? tag.Code} `,
			}));
	const prefix = /^(start|switch|log)\s+/i.exec(query)?.[0] ?? "";
	const bucketQuery = query.slice(prefix.length).toLowerCase();
	const bucketOptions = buckets.value
		.filter((bucket) =>
			`${bucket.Code} ${bucket.Name}`.toLowerCase().includes(bucketQuery),
		)
		.map((bucket) => ({
			label: `${bucket.Code} · ${bucket.Name}`,
			// Quoted with whichever quote mark the spelling does not contain.
			value: `${prefix}${quoteToken(uniqueSpelling(bucket, buckets.value, (value) => quoteToken(value) != null) ?? bucket.Code) ?? bucket.Code} `,
		}));
	const pages = prefix
		? []
		: quickPages
				.filter((page) =>
					page.Label.toLowerCase().includes(
						query.replace(/^go\s+/i, "").toLowerCase(),
					),
				)
				.map((page) => ({
					label: `Go to ${page.Label}`,
					value: `go ${page.aliases[0]}`,
				}));
	return [...bucketOptions, ...pages].slice(0, 8);
});
function choose(index: number) {
	const suggestion = suggestions.value[index];
	if (!suggestion) return;
	text.value = suggestion.value;
	active.value = -1;
	input.value?.inputRef?.focus();
}
function onKeydown(event: KeyboardEvent) {
	// Safari reports the Enter that confirms an IME candidate with
	// isComposing false but keyCode 229; it must not run the command.
	if (event.isComposing || event.keyCode === 229) {
		if (event.key === "Enter") event.preventDefault();
		return;
	}
	// A held Enter repeats: the first press may insert a suggestion, and the
	// repeat must not then run the command nobody has looked at yet.
	if (event.key === "Enter" && event.repeat) {
		event.preventDefault();
		return;
	}
	if (
		(event.key === "ArrowDown" || event.key === "ArrowUp") &&
		suggestions.value.length
	) {
		event.preventDefault();
		active.value =
			active.value < 0
				? event.key === "ArrowDown"
					? 0
					: suggestions.value.length - 1
				: (active.value +
						(event.key === "ArrowDown" ? 1 : -1) +
						suggestions.value.length) %
					suggestions.value.length;
		document
			.getElementById(`${listId}-${active.value}`)
			?.scrollIntoView({ block: "nearest" });
	} else if (
		((event.key === "Tab" && !event.shiftKey) || event.key === "Enter") &&
		active.value >= 0
	) {
		event.preventDefault();
		choose(active.value);
	}
}
async function submit() {
	if (pending.value || loading.value || loadError.value || !result.value.Ok)
		return;
	const intent = result.value.Intent;
	if (intent.Kind === "navigate") {
		open.value = false;
		await navigateTo(intent.Path);
		return;
	}
	const submittedSession = session;
	const request = quickCommandRequest(intent);
	const answer = await run(
		() =>
			$fetch<IActionResult<number | null>>(request.path, {
				method: "POST",
				body: request.body,
			}),
		{ pending, errorTitle: "Couldn't execute command" },
	);
	if (!answer) return;
	if (!answer.Success) {
		// Each await below can outlive the dialog it was sent from: a refusal
		// shows in that dialog only, and as a toast once it has closed.
		const stillOpen = () => open.value && session === submittedSession;
		let message =
			answer.Message ||
			"The action was refused. Reopen Quick entry to reload the timer and try again.";
		// Refresh the clock after a refused log and the timer after a refused transition.
		if (stillOpen()) await loadContext();
		if (stillOpen() && !loadError.value && intent.Kind !== "log") {
			// The server refuses a start, switch or stop when the timer is not
			// the one the preview was built from.
			const expected = intent.Kind === "start" ? null : intent.ExpectedStartTime;
			const running = flow.value?.IsRunning ? flow.value.StartTime : null;
			if (running !== expected) {
				message =
					"Your timer changed in another tab or on another device. Check the preview, then press Enter again.";
				// The header timer read the same stale state.
				await refreshNuxtData();
			}
		}
		if (stillOpen()) actionError.value = message;
		else notifyError(message);
		return;
	}
	notifySuccess(
		intent.Kind === "log"
			? "Entry saved"
			: intent.Kind === "stop"
				? "Timer stopped"
				: "Timer saved",
	);
	if (session === submittedSession) open.value = false;
	else if (open.value) await loadContext();
	await refreshNuxtData();
}
</script>
