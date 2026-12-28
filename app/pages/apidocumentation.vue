<template>
	<div class="max-w-4xl mx-auto p-6 space-y-10">
		<div>
			<h1 class="text-4xl font-bold mb-2">TimeHex API Documentation</h1>
			<p class="text-sm text-gray-500 dark:text-gray-400">
				Generated from this server's routes. The same description is available as OpenAPI 3.1 at
				<!-- `external`: a server route, not a page, so the router must not try to resolve it. -->
				<ULink :href="openapiUrl" external class="text-primary underline">{{ openapiUrl }}</ULink>.
			</p>
		</div>

		<UAlert
			title="Beta Disclaimer"
			icon="i-lucide-triangle-alert"
			description="TimeHex is in beta. There may be downtime and bugs. Changes to the API follow the rules under Versioning below. Input validation is minimal — please don't try to break things."
			color="warning"
			variant="subtle"
		/>

		<!-- Table of Contents -->
		<nav aria-label="On this page" class="border border-gray-200 dark:border-gray-700 rounded-lg px-4 py-3 space-y-2">
			<div class="text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">On this page</div>
			<div class="flex flex-wrap gap-x-4 gap-y-1">
				<a
					v-for="section in tocSections"
					:key="section.id"
					:href="`#${section.id}`"
					class="text-sm text-primary hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary rounded-sm"
					@click.prevent="scrollToSection(section.id)"
				>
					{{ section.label }}
				</a>
			</div>
		</nav>

		<!-- Authentication -->
		<section id="authentication" class="space-y-4 scroll-mt-6">
			<h2 class="text-2xl font-semibold border-b pb-2">Authentication</h2>
			<p>
				API keys are managed on the <ULink href="/settings" class="text-primary underline">Settings</ULink> page
				under <strong>API Access</strong>. You can create multiple named keys, each with either
				<code :class="codeClass">read_only</code> or <code :class="codeClass">edit</code> permissions.
				Save your key immediately — it cannot be retrieved after you close the dialog.
			</p>
			<p>Include your API key in every request as an HTTP header:</p>
			<pre :class="preClass">Authorization: your-api-key-here</pre>
			<p class="text-sm text-gray-500 dark:text-gray-400">
				<strong>Note:</strong> <code :class="codeClass">read_only</code> keys can only use GET endpoints.
				POST endpoints require an <code :class="codeClass">edit</code> key.
			</p>
			<p class="text-sm text-gray-500 dark:text-gray-400">
				A missing or invalid key answers <strong>401</strong>. Two different rejections answer
				<strong>403</strong>, told apart by <code :class="codeClass">data.code</code>
				in the error body: a read-only key on a POST
				(<code :class="codeClass">read_only_key</code>), and a suspended
				account (<code :class="codeClass">account_suspended</code>, which also
				carries <code :class="codeClass">suspendedUntil</code> as epoch
				milliseconds). A suspension applies to every key on the account and to the web session alike; retrying or
				re-authenticating will not clear it.
			</p>
			<pre :class="preClass">{{ suspendedErrorShape }}</pre>
			<p class="text-sm text-gray-500 dark:text-gray-400">
				A request body larger than <strong>1 MiB</strong> answers <strong>413</strong> before the endpoint
				sees it, with <code :class="codeClass">data.code</code>
				<code :class="codeClass">body_too_large</code> and the cap in
				<code :class="codeClass">data.maxBytes</code>. It is not an
				<code :class="codeClass">ActionResult</code>: nothing was attempted, so send the data in smaller
				requests rather than retrying. A body sent with a <code :class="codeClass">Content-Length</code> is
				refused before the endpoint runs; a chunked body is measured as the endpoint reads it, so an endpoint
				that takes no body (<code :class="codeClass">flow/clear-tags</code>, say) ignores one.
			</p>
			<pre :class="preClass">{{ bodyTooLargeShape }}</pre>
			<p class="text-sm text-gray-500 dark:text-gray-400">
				Response objects use <strong>PascalCase</strong> field names. POST request bodies use
				<strong>camelCase</strong>. POST endpoints return an
				<code :class="codeClass">ActionResult</code>:
			</p>
			<pre :class="preClass">{{ actionResultShape }}</pre>
		</section>

		<!-- Validation -->
		<section id="validation" class="space-y-4 scroll-mt-6">
			<h2 class="text-2xl font-semibold border-b pb-2">Validation</h2>
			<p class="text-sm text-gray-600 dark:text-gray-400">
				Buckets, tags and goals share a name, code and color, and the rules below are enforced by the
				server on both create and edit. A rejected write returns
				<code :class="codeClass">Success: false</code>
				with the reason in <code :class="codeClass">Message</code>
				(HTTP 200 — check the field, not the status code).
			</p>
			<pre :class="preClass">{{ validationRules }}</pre>
			<p class="text-sm text-gray-500 dark:text-gray-400">
				Values are normalized before they are stored, so a difference in spelling is corrected rather than
				refused: names are trimmed, codes are upper-cased, and colors are lower-cased with
				<code :class="codeClass">#abc</code> expanded to
				<code :class="codeClass">#aabbcc</code>. What you
				read back is the normalized value.
			</p>
			<p class="text-sm text-gray-500 dark:text-gray-400">
				Where an endpoint marks a field optional (<code :class="codeClass">tag/edit</code>),
				leaving it out keeps the stored value. Sending it as
				<code :class="codeClass">null</code> is not the same
				thing: that is a value, and it is validated like any other. On
				<code :class="codeClass">goal/edit</code> every field
				is required — the edit versions the goal from the body it is given, so an omitted
				<code :class="codeClass">favorite</code> would clear
				the flag rather than keep it, and is refused instead.
			</p>
			<p class="text-sm text-gray-500 dark:text-gray-400">
				<strong>Rows written before these rules existed are not rewritten.</strong> On an edit, a name, code or
				color submitted exactly as it is already stored is accepted even if it breaks a rule above, so reading a
				row and posting it back with one field changed always works. Any field you actually change has to satisfy
				the rule.
			</p>
		</section>

		<!-- Versioning -->
		<section id="versioning" class="space-y-4 scroll-mt-6">
			<h2 class="text-2xl font-semibold border-b pb-2">Versioning</h2>
			<p>
				This server speaks API version <strong>{{ API_VERSION }}</strong> and supports clients built for version
				<strong>{{ MINIMUM_CLIENT_API_VERSION }}</strong> or later.
			</p>
			<p class="text-sm text-gray-500 dark:text-gray-400">
				Every change to the API raises the version by one, so servers can be on different versions. Read both numbers
				from <code :class="codeClass">GET /api/version</code>, which needs no API key, and compare them with the version
				your client was built for and the oldest one it supports:
			</p>
			<pre :class="preClass">{{ versionRules }}</pre>
			<p class="text-sm text-gray-500 dark:text-gray-400">
				Expect new endpoints, new response fields and new optional request fields at any time, and ignore a field you
				don't know. Anything that would break an existing client is marked deprecated first and keeps working for at
				least {{ API_SUPPORT_MONTHS }} months after its replacement ships, unless a security fix can't wait.
			</p>
			<dl class="space-y-4">
				<div v-for="entry in apiVersions" :key="entry.version" class="space-y-1">
					<dt class="font-medium">
						Version {{ entry.version }}
						<span class="text-sm font-normal text-gray-500 dark:text-gray-400">· {{ entry.date }}</span>
					</dt>
					<dd v-for="(change, index) in entry.changes" :key="index" class="text-sm text-gray-600 dark:text-gray-400">
						<strong>{{ change.label }}:</strong>&nbsp;<template v-for="(segment, segmentIndex) in change.text" :key="segmentIndex">
							<code v-if="segment.code" :class="codeClass">{{ segment.text }}</code>
							<template v-else>{{ segment.text }}</template>
						</template>
					</dd>
				</div>
			</dl>
		</section>

		<div v-if="error" role="alert">
			<UAlert
				title="The endpoint reference could not be loaded"
				:description="`GET ${openapiUrl} failed: ${error.message}`"
				icon="i-lucide-circle-alert"
				color="error"
				variant="subtle"
			/>
		</div>

		<!-- One section per tag in the generated spec -->
		<section v-for="section in sections" :id="section.id" :key="section.id" class="space-y-4 scroll-mt-6">
			<h2 class="text-2xl font-semibold border-b pb-2">{{ section.name }}</h2>
			<p v-for="(paragraph, index) in section.description" :key="index" class="text-sm text-gray-500 dark:text-gray-400">
				<template v-for="(segment, segmentIndex) in paragraph" :key="segmentIndex">
					<code v-if="segment.code" :class="codeClass">{{ segment.text }}</code>
					<template v-else>{{ segment.text }}</template>
				</template>
			</p>

			<div
				v-for="endpoint in section.endpoints"
				:id="endpoint.anchor"
				:key="endpoint.anchor"
				class="border border-gray-200 dark:border-gray-700 rounded-lg overflow-hidden scroll-mt-6"
			>
				<h3 class="flex flex-wrap items-center gap-3 px-4 py-3 bg-gray-50 dark:bg-gray-800/50">
					<span
						class="text-xs font-bold font-mono px-2 py-1 rounded"
						:class="endpoint.method === 'GET'
							? 'bg-green-100 text-green-800 dark:bg-green-900 dark:text-green-200'
							: 'bg-blue-100 text-blue-800 dark:bg-blue-900 dark:text-blue-200'"
					>{{ endpoint.method }}</span>
					<span class="font-mono text-sm font-medium break-all">{{ endpoint.path }}</span>
					<span v-if="endpoint.editKeyRequired" class="ml-auto text-xs text-warning font-medium">edit key required</span>
				</h3>
				<div class="px-4 py-3 space-y-3">
					<p class="text-sm text-gray-600 dark:text-gray-400">{{ endpoint.summary }}</p>
					<p v-for="(paragraph, index) in endpoint.description" :key="index" class="text-sm text-gray-500 dark:text-gray-400">
						<template v-for="(segment, segmentIndex) in paragraph" :key="segmentIndex">
							<code v-if="segment.code" :class="codeClass">{{ segment.text }}</code>
							<template v-else>{{ segment.text }}</template>
						</template>
					</p>
					<template v-for="block in blocks(endpoint)" :key="block.label">
						<div class="text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">{{ block.label }}</div>
						<pre :class="preClass">{{ block.shape }}</pre>
					</template>
				</div>
			</div>
		</section>
	</div>
</template>

<script setup lang="ts">
import { API_CHANGELOG, API_SUPPORT_MONTHS, API_VERSION, MINIMUM_CLIENT_API_VERSION, type ApiChange } from "~~/shared/api/changelog";
import type { OpenApiDocument } from "~~/shared/types/openApi";
import { withAppBaseUrl } from "~~/shared/utils/appUrl";
import { describe, docSections, type DocEndpoint } from "~/utils/openApiDisplay";

definePageMeta({
	layout: "auth"
});

useHead({ title: "API Documentation" });

const openapiUrl = withAppBaseUrl("/openapi.json", useRuntimeConfig().app.baseURL);

// The chips set their own colour: inside muted paragraphs, gray-500 on gray-100 is below 4.5:1.
const codeClass = "text-xs text-gray-800 dark:text-gray-200 bg-gray-100 dark:bg-gray-800 px-1 py-0.5 rounded font-mono";
// Wrapped rather than scrolled: a scrolling block would have to be a tab stop
// (axe scrollable-region-focusable), and there are over a hundred of them.
const preClass = "bg-gray-100 dark:bg-gray-800 rounded p-3 text-xs whitespace-pre-wrap break-words leading-relaxed";

// The endpoint reference is the server's own spec, built from each route's
// `defineRouteMeta` (server/routes/openapi.json.get.ts). A route that declares
// metadata appears here with no change to this page.
const { data: spec, error } = await useFetch<OpenApiDocument>("/openapi.json");

const sections = computed(() => (spec.value == null ? [] : docSections(spec.value)));

const tocSections = computed(() => [
	{ id: "authentication", label: "Authentication" },
	{ id: "validation", label: "Validation" },
	{ id: "versioning", label: "Versioning" },
	...sections.value.map((section) => ({ id: section.id, label: section.name })),
]);

function blocks(endpoint: DocEndpoint): { label: string; shape: string }[] {
	const all = [
		{ label: "Path Parameters", shape: endpoint.pathParameters },
		{ label: "Query Parameters", shape: endpoint.queryParameters },
		{ label: "Request Body", shape: endpoint.requestBody },
		{ label: "Response", shape: endpoint.response },
	];
	return all.filter((block): block is { label: string; shape: string } => block.shape != null);
}

function scrollToSection(id: string) {
	document.getElementById(id)?.scrollIntoView({ behavior: "smooth" });
	history.replaceState(history.state, "", `#${id}`);
}

const CHANGE_LABELS: Record<ApiChange["kind"], string> = {
	added: "Added",
	changed: "Changed",
	deprecated: "Deprecated",
	removed: "Removed",
};

const apiVersions = API_CHANGELOG.map((entry) => ({
	version: entry.version,
	// In UTC, so the server and the browser agree on the day.
	date: new Date(entry.date).toLocaleDateString("en-US", { dateStyle: "long", timeZone: "UTC" }),
	changes: entry.changes.map((change) => ({
		label: CHANGE_LABELS[change.kind],
		text: describe(change.text).flat(),
	})),
}));

const versionRules = `Your version < MinimumClientApiVersion   Your client needs an update
ApiVersion < your oldest supported      The server needs an update
404                                     The server predates versioning: version 0
Anything else                           They work together`;

const actionResultShape = `{
  Success: boolean         // Whether the action happened
  Message: string          // Developer-facing feedback
  ResponseObject: T | null  // Any data the frontend needs (often null)
}`;

const suspendedErrorShape = `{
  statusCode: 403
  statusMessage: "This account is suspended"
  data: {
    code: "account_suspended"
    suspendedUntil: number   // Epoch ms the suspension lifts
  }
}`;

const bodyTooLargeShape = `{
  statusCode: 413
  statusMessage: "Request body too large"
  data: {
    code: "body_too_large"
    maxBytes: number         // The cap the body exceeded
  }
}`;

const validationRules = `name    1-255 characters after trimming
code    3 or 4 letters or digits (A-Z, 0-9); upper-cased when stored
color   Six-digit hex, "#rrggbb" ("#rgb" shorthand is expanded)

Goals also:
weight      A number greater than 0 and at most 1000
favorite    true or false
buckets     A list of bucket ids you own
goalRanges  Minimum/Maximum: null, or whole seconds from 0 to 604800;
            Minimum must not exceed Maximum`;
</script>
