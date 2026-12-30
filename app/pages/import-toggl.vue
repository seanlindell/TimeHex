<template>
    <div class="@container max-w-4xl wrap-anywhere">
        <PageHeader title="Import from Toggl" description="Upload a Toggl Track Detailed report CSV. Nothing is saved until you review the mappings and confirm." />
        <ol v-if="!result" class="grid grid-cols-3 gap-3 mb-5" aria-label="Import steps">
            <li
                v-for="(label, stage, index) in stages" :key="stage"
                class="text-sm"
                :class="step === stage ? 'border-t-4 pt-2 border-primary font-bold text-primary' : 'border-t-2 pt-2.5 border-accented font-medium text-muted'"
                :aria-current="step === stage ? 'step' : undefined"
            >
                {{ index + 1 }}. {{ label }}
            </li>
        </ol>
        <div v-if="error" role="alert" class="mb-4"><UAlert title="Import error" :description="error" color="error" /></div>
        <div v-if="result" role="status" class="panel p-4 @min-[36rem]:p-6 space-y-4">
            <h2 class="display text-xl text-highlighted">Import complete</h2>
            <p>{{ result.Imported }} entries imported. {{ result.Skipped }} duplicate rows skipped.</p>
            <div class="flex flex-wrap gap-3">
                <UButton to="/dashboard">Go to dashboard</UButton>
                <UButton color="neutral" variant="outline" @click="reset">Import another file</UButton>
            </div>
        </div>
        <form v-else-if="step === 'upload'" class="panel p-4 @min-[36rem]:p-6 space-y-5" @submit.prevent="upload">
            <div class="space-y-2 rounded-xl border border-dashed border-accented p-4 bg-(--th-shell)">
                <label for="toggl-file" class="block font-bold text-highlighted">Toggl CSV file</label>
                <input id="toggl-file" type="file" accept=".csv,text/csv" aria-describedby="toggl-file-help" :disabled="busy" class="block w-full min-w-0 text-sm file:rounded-lg file:font-bold file:bg-default file:border file:border-default file:px-3 file:py-2 file:mr-3 file:cursor-pointer focus-visible:outline-2 focus-visible:outline-primary" required @change="chooseFile">
                <p id="toggl-file-help" class="text-sm text-muted">UTF-8, comma-delimited, at most 16 MiB and 100,000 entries. Only import your own history.</p>
            </div>
            <div class="grid gap-5 @min-[38rem]:grid-cols-2">
                <UFormField label="Date format" help="Choose the format in your export. Ambiguous dates are never guessed.">
                    <USelect v-model="options.DateFormat" size="lg" :items="dateFormats" :disabled="busy" class="w-full" />
                </UFormField>
                <UFormField label="Repeated DST times" help="Nonexistent times during a clock change are always rejected. Earlier/later applies to every repeated clock time in this file.">
                    <USelect v-model="options.Overlap" size="lg" :items="overlapChoices" :disabled="busy" class="w-full" />
                </UFormField>
            </div>
            <UCheckbox v-model="options.IncludeClient" label="Group buckets by Client and Project" :disabled="busy" />
            <p class="text-sm text-muted leading-relaxed">Use a 24-hour or AM/PM clock, with or without seconds. Dates may omit leading zeros. The CSV may include a UTF-8 BOM and quoted commas or line breaks. Separate tags with commas or semicolons.</p>
            <p class="text-sm text-muted leading-relaxed">Export with Toggl's Improved duration format. TimeHex calculates duration from start and end times and checks it against the exported duration during a repeated daylight-saving hour. Shorten descriptions over 255 characters before importing. Billing, amount, task and user columns aren't imported.</p>
            <UButton type="submit" size="lg" :loading="busy" :disabled="!file" icon="i-lucide-upload">Upload and map</UButton>
        </form>
        <form v-else-if="step === 'mapping'" class="panel p-4 @min-[36rem]:p-6 space-y-6" @submit.prevent="review">
            <h2 class="display text-xl text-highlighted">Map projects and tags</h2>
            <p class="font-semibold tabular-nums">{{ preview?.Rows }} rows. Times use {{ preview?.Timezone }}. {{ ownership }}</p>
            <div v-if="preview?.Errors.length" role="alert">
                <p>{{ preview.ErrorCount }} problems found. Up to 50 row errors are shown; correct the CSV and upload again if needed.</p>
                <ul class="list-disc pl-6"><li v-for="message in preview.Errors" :key="message">{{ message }}</li></ul>
            </div>
            <div v-for="group in groups" :key="group.kind" class="space-y-4">
                <h3 class="text-lg font-semibold text-highlighted">{{ group.label }}</h3>
                <div v-for="mapping in group.mappings" :key="mapping.Source" class="bg-(--th-shell) rounded-xl p-4 space-y-3">
                    <p v-if="!group.needed.includes(mapping.Source)">{{ sourceLabel(mapping.Source, group.kind) }}: already imported; no mapping needed.</p>
                    <UFormField v-else :label="sourceLabel(mapping.Source, group.kind)">
                        <USelect v-model="mapping.ExistingId" :disabled="busy" :items="[{ label: 'Create new', value: 0 }, ...group.existing.map(item => ({ label: existingLabel(item, group.kind), value: item.Id }))]" class="w-full" />
                    </UFormField>
                    <div v-if="group.needed.includes(mapping.Source) && !mapping.ExistingId" class="grid gap-3 @min-[40rem]:grid-cols-[minmax(0,1fr)_12rem_9rem]">
                        <UFormField :label="`Name for ${sourceLabel(mapping.Source, group.kind)}`" :error="createErrors(mapping).name ?? undefined">
                            <UInput v-model="mapping.Create.name" class="w-full" :disabled="busy" required />
                        </UFormField>
                        <UFormField :label="`Code for ${sourceLabel(mapping.Source, group.kind)}`" help="3–4 letters or digits; unique in this catalog." :error="createErrors(mapping).code ?? undefined">
                            <UInput v-model="mapping.Create.code" class="w-full" :disabled="busy" required maxlength="4" />
                        </UFormField>
                        <UFormField :label="`Color for ${sourceLabel(mapping.Source, group.kind)}`" :error="createErrors(mapping).color ?? undefined">
                            <UInput v-model="mapping.Create.color" class="w-full" :disabled="busy" type="color" :ui="{ base: 'swatch min-h-10 cursor-pointer' }" />
                        </UFormField>
                    </div>
                </div>
            </div>
            <div class="flex flex-wrap gap-3 pt-4 border-t border-default">
                <UButton type="submit" :loading="busy">Review import</UButton>
                <UButton color="neutral" variant="outline" :disabled="busy" @click="reset">Choose another file</UButton>
            </div>
        </form>
        <div v-else-if="step === 'confirm' && preview" class="panel p-4 @min-[36rem]:p-6 space-y-4">
            <h2 class="display text-xl text-highlighted">Confirm import</h2>
            <p class="font-semibold tabular-nums">{{ preview.Ready }} entries ready. {{ preview.Duplicates }} duplicate rows will be skipped. Timezone: {{ preview.Timezone }}. {{ ownership }}</p>
            <p class="text-sm text-muted leading-relaxed">Entries keep their original interval. Reports use your day ownership setting. New catalog items are created only for rows ready to import. Duplicate protection survives entry edits and deletions; identical source rows count once. New duplicates committed since this preview will also be skipped.</p>
            <h3 class="text-lg font-semibold text-highlighted">Reviewed mappings</h3>
            <ul class="list-disc pl-6"><li v-for="(mapping, index) in mappingSummary" :key="index">{{ mapping }}</li></ul>
            <h3 class="text-lg font-semibold text-highlighted">First {{ preview.Samples.length }} entries</h3>
            <ul class="space-y-2"><li v-for="entry in preview.Samples" :key="entry.Fingerprint" class="bg-(--th-shell) rounded-xl p-3 text-sm">
                Record {{ entry.Row }}: {{ local(entry.StartTime) }} → {{ local(entry.EndTime) }} · {{ sourceLabel(entry.Project, 'bucket') }} · {{ entry.Description || '(no description)' }} · Tags: {{ entry.Tags.join(', ') || 'none' }}
            </li></ul>
            <UCheckbox v-model="confirmed" label="I reviewed the timezone, mappings and preview and want to import these entries" />
            <div class="flex flex-wrap gap-3 pt-4 border-t border-default">
                <UButton :disabled="!confirmed" :loading="busy" @click="commit">Confirm import</UButton>
                <UButton color="neutral" variant="outline" :disabled="busy" @click="step = 'mapping'; confirmed = false">Back to mapping</UButton>
            </div>
        </div>
    </div>
</template>

<script setup lang="ts">
import { DateTime } from "luxon";
import type { ImportInput, ImportOptions, ImportPreview, ImportResult, ImportTarget } from "~~/shared/types/view/ImportView";
import type { Bucket } from "~~/shared/types/service/Bucket";
import type { Tag } from "~~/shared/types/service/Tag";
import type { IActionResult } from "~~/shared/types/view/interfaces/IActionResult";
import { catalogIdentityErrors } from "~~/shared/utils/catalogValidation";

useHead({ title: "Import from Toggl" });
type Mapping = { Source: string; ExistingId: number; Create: { name: string; code: string; color: string } };
const file = ref<File | null>(null), csv = ref("");
const stages = { upload: "Upload", mapping: "Map", confirm: "Confirm" };
const step = ref<keyof typeof stages>("upload");
const busy = ref(false), confirmed = ref(false), error = ref("");
const preview = ref<ImportPreview | null>(null), result = ref<ImportResult | null>(null);
const ownership = computed(() => {
    switch (preview.value?.EntryFillType) {
        case "start_time": return "Entries count toward the day they start.";
        case "end_time": return "Entries count toward the day they end.";
        case "split_time": return "Time is split across the days it spans.";
        default: return preview.value?.EntryFillType;
    }
});
const buckets = ref<Bucket[]>([]), tags = ref<Tag[]>([]);
const bucketMappings = ref<Mapping[]>([]), tagMappings = ref<Mapping[]>([]);
const options = reactive<ImportOptions>({ DateFormat: "yyyy-MM-dd", IncludeClient: false, Overlap: "reject" });
const dateFormats = ["yyyy-MM-dd", "MM/dd/yyyy", "dd/MM/yyyy", "dd.MM.yyyy", "yyyy/MM/dd"];
const overlapChoices = [{ label: "Reject ambiguous times", value: "reject" }, { label: "Earlier occurrence", value: "earlier" }, { label: "Later occurrence", value: "later" }];
const groups = computed(() => [
    { kind: "bucket", label: "Projects → buckets", mappings: bucketMappings.value, existing: buckets.value, needed: preview.value?.PendingProjects ?? [] },
    { kind: "tag", label: "Toggl tags → tags", mappings: tagMappings.value, existing: tags.value, needed: preview.value?.PendingTags ?? [] },
]);
/** The source shown to the person: client and project labelled apart, since either may contain " / ". */
function sourceLabel(source: string, kind: string) {
    if (kind !== "bucket") return source;
    const parts = (JSON.parse(source) as string[]).map(s => s || "(none)");
    return parts.length === 2 ? `Client “${parts[0]}”, project “${parts[1]}”` : parts[0]!;
}
/** The suggested name for a new bucket or tag, and the name an existing one is matched by. */
function sourceName(source: string, kind: string) {
    return kind === "bucket" ? (JSON.parse(source) as string[]).map(s => s || "(none)").join(" / ") : source;
}
const mappingSummary = computed(() => groups.value.flatMap(group => group.mappings.map(m => `${sourceLabel(m.Source, group.kind)} → ${!group.needed.includes(m.Source) ? 'already imported' : m.ExistingId ? existingLabel(group.existing.find(i => i.Id === m.ExistingId), group.kind) : `${m.Create.name} (${m.Create.code}, ${m.Create.color}) [new]`}`)));
const { hourCycle } = useClockFormat();
const local = (seconds: number) => DateTime.fromSeconds(seconds, { zone: preview.value?.Timezone }).toFormat(`yyyy-MM-dd ${clockPattern(hourCycle("h23"), { seconds: true })} ZZZZ`);
function chooseFile(event: Event) { file.value = (event.target as HTMLInputElement).files?.[0] ?? null; }
function reset() { step.value = "upload"; result.value = null; preview.value = null; csv.value = ""; file.value = null; confirmed.value = false; error.value = ""; }
function payload(mappings: Mapping[]): ImportTarget[] {
    return mappings.map(m => m.ExistingId ? { Source: m.Source, ExistingId: m.ExistingId } : { Source: m.Source, Create: { ...m.Create } });
}
function input(): ImportInput { return { Csv: csv.value, Options: { ...options }, Buckets: payload(bucketMappings.value), Tags: payload(tagMappings.value), PreviewDigest: preview.value?.Digest }; }
async function execute(action: () => Promise<void>) {
    if (busy.value) return;
    busy.value = true; error.value = "";
    try { await action(); }
    catch (e) { error.value = (e as { data?: { statusMessage?: string }; message?: string }).data?.statusMessage ?? (e as Error).message ?? "Import failed. Try again."; }
    finally { busy.value = false; }
}
/** An existing item as the mapping list shows it: code, name, and whether it's deleted. */
function existingLabel(item: Bucket | Tag | undefined, kind: string) {
    if (!item) return "";
    return `${item.Code} ${item.Name}${kind === "bucket" && "Deleted" in item && item.Deleted ? " (deleted)" : ""}`;
}
/** The shared rules' complaint about each field of a new item, shown beside it once it has a value. */
function createErrors(mapping: Mapping) {
    const { errors } = catalogIdentityErrors(mapping.Create);
    return { name: errors.name, code: mapping.Create.code ? errors.code : null, color: errors.color };
}
function mappings(sources: string[], existing: (Bucket | Tag)[], kind: string): Mapping[] {
    const names = sources.map(Source => sourceName(Source, kind));
    return sources.map((Source, index) => {
        const name = names[index]!;
        // Two sources suggesting one name (client "A / B" with project "C", and
        // client "A" with project "B / C") are left for the person to map.
        // Nor is a name several existing items share: which one is meant is the person's call.
        const matches = existing.filter(i => i.Name === name);
        const unique = names.indexOf(name) === names.lastIndexOf(name) && matches.length === 1;
        return { Source, ExistingId: unique ? matches[0]!.Id : 0, Create: { name, code: "", color: "#3366cc" } };
    });
}
async function upload() {
    await execute(async () => {
        if (!file.value || file.value.size > 16 * 1024 * 1024) throw new Error("Choose a CSV file at most 16 MiB.");
        try { csv.value = new TextDecoder("utf-8", { fatal: true }).decode(await file.value.arrayBuffer()); }
        catch { throw new Error("This file isn't UTF-8 text. Export it from Toggl again, or save it as CSV UTF-8, and upload that."); }
        const response = await $fetch<IActionResult<ImportPreview | null>>("/api/user/import/toggl/preview", { method: "POST", body: { Csv: csv.value, Options: options } });
        if (!response.Success || !response.ResponseObject) throw new Error(response.Message);
        preview.value = response.ResponseObject;
        buckets.value = [
            ...await $fetch<Bucket[]>("/api/bucket/all"),
            ...await $fetch<Bucket[]>("/api/bucket/alldeleted"),
        ];
        tags.value = await $fetch<Tag[]>("/api/tag/all");
        bucketMappings.value = mappings(preview.value.Projects, buckets.value, "bucket");
        tagMappings.value = mappings(preview.value.Tags, tags.value, "tag");
        step.value = "mapping";
    });
}
async function review() {
    await execute(async () => {
        const response = await $fetch<IActionResult<ImportPreview | null>>("/api/user/import/toggl/preview", { method: "POST", body: input() });
        if (!response.Success || !response.ResponseObject) throw new Error(response.Message);
        preview.value = response.ResponseObject;
        if (!preview.value.CanCommit) throw new Error(preview.value.Errors.join("\n"));
        confirmed.value = false; step.value = "confirm";
    });
}
async function commit() {
    if (!confirmed.value) return;
    await execute(async () => {
        const response = await $fetch<IActionResult<ImportResult | null>>("/api/user/import/toggl/commit", { method: "POST", body: input() });
        if (!response.Success || !response.ResponseObject) throw new Error(response.Message);
        result.value = response.ResponseObject;
    });
}
</script>
