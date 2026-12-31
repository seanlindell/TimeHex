<template>
    <ClientOnly>
        <!-- Always mounted, so a reminder that comes due on an open page is
             announced: a live region inserted with its text already in it
             may not be. -->
        <p role="status" class="sr-only">{{ visible ? "Still going? Your timer needs a check." : "" }}</p>
        <section v-if="visible" aria-label="Timer reminder" class="panel border-warning mb-5 md:mb-7 p-4 sm:px-5 flex flex-wrap items-center gap-x-6 gap-y-3">
            <div class="min-w-0 flex-1 basis-72 wrap-anywhere">
                <p aria-hidden="true" class="font-bold text-highlighted">Still going? Your timer needs a check.</p>
                <p class="mt-0.5 font-semibold tabular-nums">Running for {{ duration }}</p>
                <p class="text-sm text-muted">{{ flow?.TimeBucketName }} · {{ crossedMidnight ? 'This timer crossed local midnight.' : 'Longer than your reminder interval.' }}</p>
            </div>
            <div class="flex flex-wrap gap-2">
                <UButton color="neutral" variant="outline" :disabled="pending" @click="keepGoing">Keep going</UButton>
                <UModal v-model:open="open" title="Stop timer at…" description="Choose when this session actually ended. Time after that will be discarded.">
                    <UButton color="neutral" variant="outline" :disabled="pending" @click="prepareStop">Stop at…</UButton>
                    <template #body>
                        <form class="space-y-4" @submit.prevent="!invalidTime && stopAt(endTime, target?.start)">
                            <p>{{ suggestionReason }}</p>
                            <p class="text-sm">Started {{ target != null ? formatClock(fromSeconds(target.start), hourCycle('h23'), { date: 'MMM d', seconds: true }) : '' }}.</p>
                            <UFormField label="End time" size="xl">
                                <InputTimestamp v-model:invalid="invalidTime" v-model="endTime" />
                            </UFormField>
                            <p v-if="error" role="alert" class="text-error">{{ error }}</p>
                            <UButton type="submit" :disabled="invalidTime" :loading="pending">Stop at chosen time</UButton>
                        </form>
                    </template>
                </UModal>
                <UButton color="warning" :loading="pending" @click="stopAt(undefined, flow?.StartTime ?? undefined)">Stop now</UButton>
            </div>
            <p v-if="error && !open" role="alert" class="basis-full text-error">{{ error }}</p>
        </section>
    </ClientOnly>
</template>

<script setup lang="ts">
import { useEventListener, useIntervalFn, useLocalStorage, useThrottleFn } from "@vueuse/core";
import type { CurrentFlowView } from "~~/shared/types/view/CurrentFlowView";
import { formatClock } from "~~/shared/utils/clockFormat";
import type { IActionResult } from "~~/shared/types/view/interfaces/IActionResult";
import { shouldRemind, nextReminder, suggestedStop, laterReading, serverSecondsAt, type ServerClockReading } from "~~/shared/utils/forgottenTimer";

const { loggedIn, user } = useUserSession();
const { timezone, timezoneView, fromSeconds, refresh: refreshTimezone } = useAccountTimezone();
const { run } = useApi();
const { data: latestFlow, shown: shownFlow, refresh, poll: pollFlow } = await useCurrentFlow();
const open = ref(false);
// While the "Stop at…" dialog is open, keep the last confirmed timer view so
// a failed header poll cannot clear `flow` and unmount the dialog inside
// `v-if="visible"`. A confirmed stop or replacement updates `shownFlow` and
// still closes it.
const flow = computed(() => (open.value ? shownFlow.value : latestFlow.value));
// The latest read, not the last known one: after a failed read, whether the
// reminder is due can't be told.
const { data: settings, refresh: refreshSettings } = useAccountSettings();
const { hourCycle } = useClockFormat();
// When the timer was last read, to estimate the server's clock from the
// `Duration` it reported then. `performance.now()` rather than the device
// clock, which can be corrected in between.
let flowReadAt = performance.now();
// The server's clock, read from the timer (`StartTime + Duration`). Every
// "now" below is the server's, estimated from it, because the timer's start is
// a server instant: a device clock running a day fast would otherwise flag a
// timer started a minute ago as forgotten (REC-2), and one running slow would
// hold the reminder back. Taken again on every read: the poll, and a tab
// becoming visible again, which also covers a sleep `performance.now()` may
// not have counted. Kept when the timer stops: the clock is the same.
let serverClock: ServerClockReading | null = null;
/** The server's time now, in whole seconds; the device's until a running timer has been read. */
function clockNow(): number {
    return Math.floor(serverClock == null ? Date.now() / 1000 : serverSecondsAt(serverClock, performance.now()));
}
const now = ref(clockNow());
// A timer stopped or switched elsewhere: refresh the page, not just this banner (#292).
const { noteFlow } = useLiveRefresh();
watch(latestFlow, (view) => {
    noteFlow(view);
    flowReadAt = performance.now();
    if (view?.StartTime != null && view.Duration != null) {
        serverClock = laterReading(serverClock, { serverSeconds: view.StartTime + view.Duration, readAt: flowReadAt });
    }
    // At once, not at the next tick: the reminder for a timer that has just
    // appeared must not be judged on the device's clock in between.
    now.value = clockNow();
}, { immediate: true });
const pending = ref(false);
const error = ref("");
const invalidTime = ref(false);
const endTime = ref(0);
const suggestionReason = ref("");
// The timer the dialog was opened for. Its start goes with the stop as
// `expectedStartTime`, so a time chosen for it can't end a timer started since.
const target = ref<{ start: number } | null>(null);
// Local to this browser, scoped to the account and exact flow generation.
const REMINDER_STORAGE_KEY = "timehex-timer-reminders";
const memory = useLocalStorage<Record<string, { lastSeen?: number; snoozedUntil?: number }>>(REMINDER_STORAGE_KEY, {});
const identity = computed(() => loggedIn.value && user.value?.id != null && flow.value?.Id != null
    ? `${user.value.id}:${flow.value.Id}:${flow.value.StartTime}` : null);
// Only the current generation needs browser memory. Drop completed flows and
// old snapshot-based keys, including when signing out or switching accounts.
watch(identity, (key) => {
    // A failed/background fetch clears Nuxt's data, not the running timer.
    // Preserve memory until a successful response confirms its generation.
    if (loggedIn.value && flow.value == null) return;
    const current = key == null ? undefined : memory.value[key];
    memory.value = key != null && current != null ? { [key]: current } : {};
}, { immediate: true });
// Signing out removes this component (the layout's `v-if`) before the watcher
// above would see it, so clear what it remembered on the way out. Directly:
// `useLocalStorage` writes through a watcher that goes with the component.
onBeforeUnmount(() => {
    if (loggedIn.value) return;
    try { localStorage.removeItem(REMINDER_STORAGE_KEY); } catch { /* storage unavailable: nothing kept */ }
});
const hours = computed(() => settings.value?.ForgottenTimerHours ?? 4);
const crossedMidnight = computed(() => flow.value?.StartTime != null && fromSeconds(flow.value.StartTime).toISODate() !== fromSeconds(now.value).toISODate());
const visible = computed(() => loggedIn.value && settings.value != null && timezone.value != null && flow.value?.StartTime != null
    && shouldRemind(flow.value.StartTime, now.value, hours.value, timezone.value, (identity.value == null ? undefined : memory.value[identity.value])?.snoozedUntil));
const duration = computed(() => {
    const minutes = Math.floor((now.value - (flow.value?.StartTime ?? now.value)) / 60);
    return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
});

// The dialog lives inside the banner: when the banner goes (the timer was
// stopped or replaced elsewhere), close it too, or `open` would keep pausing
// the poll below.
// The same when the timer is replaced by another one, so the dialog never
// submits for a timer that has gone.
watch(visible, (shown) => { if (!shown) open.value = false; });
watch(identity, () => { open.value = false; });

function recordActivity() {
    // Preserve the last pre-warning observation for the suggestion. The input
    // that opens the dialog must not become the proposed end of the absence,
    // and neither may input while the settings or zone are unknown, when
    // whether the timer is overdue can't be told.
    // One clock reading decides both whether the reminder is due and what is
    // recorded, so input just past the threshold isn't taken for activity.
    now.value = clockNow();
    if (identity.value == null || document.hidden || visible.value) return;
    if (settings.value == null || timezone.value == null) return;
    memory.value[identity.value] = { ...memory.value[identity.value], lastSeen: now.value };
}
// Avoid serializing storage on every keystroke; recheck the active flow and
// visibility when the throttled callback runs.
const recordThrottledActivity = useThrottleFn(recordActivity, 1000);
useEventListener("pointerdown", recordThrottledActivity, { passive: true });
useEventListener("keydown", recordThrottledActivity);
async function refreshAll(mode: "poll" | "cancel") {
    if (mode === "poll") void pollFlow();
    else void refresh({ dedupe: "cancel" });
    await refreshSettings({ dedupe: mode === "poll" ? "defer" : "cancel" });
    // The zone sets local midnight and the picker's clock. Ask again when it
    // never loaded, or when the settings say another tab has changed it.
    if (timezone.value == null || (settings.value != null && timezoneView.value?.TimezoneId !== settings.value.TimezoneId)) {
        await refreshTimezone({ dedupe: mode === "poll" ? "defer" : "cancel" });
    }
}
useEventListener(() => import.meta.client ? document : undefined, "visibilitychange", () => { if (!document.hidden) { now.value = clockNow(); void refreshAll("cancel"); } });
useIntervalFn(() => { now.value = clockNow(); }, 1000);
// Follow changes made by iOS/another tab, in the timer and in the settings
// the whole page shares, even when the page stays visible and nobody opens a
// timer dialog here.
useIntervalFn(() => { if (!document.hidden && !open.value) void refreshAll("poll"); }, 30000);

function keepGoing() {
    if (flow.value?.StartTime == null || identity.value == null) return;
    memory.value[identity.value] = { lastSeen: now.value, snoozedUntil: nextReminder(flow.value.StartTime, now.value, hours.value) };
}
/** The suggested end for `view`, capped at the server's time as of `readAt`. */
function suggestEnd(view: CurrentFlowView & { StartTime: number }, readAt: number) {
    const suggestion = suggestedStop(view.StartTime, now.value, hours.value, (identity.value == null ? undefined : memory.value[identity.value])?.lastSeen);
    // Capped at the server's time now, estimated from its answer, so a device
    // clock that runs ahead can't suggest an end the server refuses.
    const serverNow = view.StartTime + (view.Duration ?? 0) + (performance.now() - readAt) / 1000;
    return { endTime: Math.floor(Math.min(suggestion.endTime, serverNow)), reason: suggestion.reason };
}

// Whether the user has chosen an end (or submitted one) since the dialog
// opened, so the check below never replaces their choice.
let endChosen = false;
let settingEnd = false;
watch(endTime, () => { if (!settingEnd) endChosen = true; });
function suggestEndTime(value: number) {
    settingEnd = true;
    endTime.value = value;
    nextTick(() => { settingEnd = false; });
}

function prepareStop() {
    if (flow.value?.Id == null || flow.value.StartTime == null) return;
    const opened = identity.value;
    target.value = { start: flow.value.StartTime };
    const first = suggestEnd({ ...flow.value, StartTime: flow.value.StartTime }, flowReadAt);
    endChosen = false;
    suggestEndTime(first.endTime);
    suggestionReason.value = first.reason;
    error.value = "";
    // The open dialog pauses the poll, so check the timer is still this one,
    // with a request of its own: a failure here leaves the dialog and the
    // banner alone (the stop is guarded on the server anyway), where the
    // shared fetch would clear the timer and close both.
    $fetch<CurrentFlowView>("/api/flow/current").then((fresh) => {
        // Counted from the answer's arrival: its `Duration` was taken before
        // that, so the cap errs early rather than into the future.
        const receivedAt = performance.now();
        if (!open.value || identity.value !== opened) return;
        if (fresh.Id !== flow.value?.Id || fresh.StartTime !== target.value?.start) {
            // Stopped or replaced elsewhere: close now, and bring the banner
            // up to date.
            open.value = false;
            void refresh({ dedupe: "cancel" });
            return;
        }
        // Same timer: a fresh server time for the cap, unless the user has
        // already chosen an end.
        if (!endChosen && fresh.StartTime != null) {
            suggestEndTime(suggestEnd({ ...fresh, StartTime: fresh.StartTime }, receivedAt).endTime);
        }
    }).catch(() => { /* keep the dialog; the server checks the stop */ });
}
/** Stops the timer that started at `expectedStart`, at `end` or (omitted) now. */
async function stopAt(end: number | undefined, expectedStart: number | undefined) {
    if (pending.value || expectedStart == null) return;
    endChosen = true;
    // An obvious mistake stays in the dialog. Whether the end is still in the
    // future is the server's call, on its own clock: the device's may be off.
    if (end !== undefined && end <= expectedStart) {
        error.value = "End time must be after the timer started.";
        return;
    }
    const result = await run(() => $fetch<IActionResult<null>>("/api/flow/stop", {
        method: "POST", body: { expectedStartTime: expectedStart, endTime: end },
    }), { pending, errorTitle: "Couldn't stop timer" });
    if (!result) return;
    if (!result.Success) { error.value = result.Message; await refresh({ dedupe: "cancel" }); return; }
    open.value = false;
    error.value = "";
    await refreshNuxtData();
}
</script>
