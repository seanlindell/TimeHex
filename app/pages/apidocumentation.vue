<template>
	<div class="max-w-4xl mx-auto p-6 space-y-10">
		<div>
			<div class="text-4xl font-bold mb-2">TimeHex API Documentation</div>
			<div class="text-sm text-gray-500 dark:text-gray-400">Last updated: 2026-09-26</div>
		</div>

		<UAlert
			title="Beta Disclaimer"
			icon="i-lucide-triangle-alert"
			description="TimeHex is in beta. There may be downtime, bugs, and breaking changes. Input validation is minimal — please don't try to break things."
			color="warning"
			variant="subtle"
		/>

		<!-- Table of Contents -->
		<nav class="border border-gray-200 dark:border-gray-700 rounded-lg px-4 py-3 space-y-2">
			<div class="text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">On this page</div>
			<div class="flex flex-wrap gap-x-4 gap-y-1">
				<a
					v-for="section in tocSections"
					:key="section.id"
					:href="`#${section.id}`"
					class="text-sm text-primary hover:underline"
					@click.prevent="scrollToSection(section.id)"
				>
					{{ section.label }}
				</a>
			</div>
		</nav>

		<!-- Authentication -->
		<section id="authentication" class="space-y-4 scroll-mt-6">
			<div class="text-2xl font-semibold border-b pb-2">Authentication</div>
			<p>
				API keys are managed on the <ULink href="/settings" class="text-primary underline">Settings</ULink> page
				under <strong>API Access</strong>. You can create multiple named keys, each with either
				<code class="text-xs bg-gray-100 dark:bg-gray-800 px-1 py-0.5 rounded font-mono">read_only</code> or <code class="text-xs bg-gray-100 dark:bg-gray-800 px-1 py-0.5 rounded font-mono">edit</code> permissions.
				Save your key immediately — it cannot be retrieved after you close the dialog.
			</p>
			<p>Include your API key in every request as an HTTP header:</p>
			<pre class="bg-gray-100 dark:bg-gray-800 rounded p-3 text-xs overflow-x-auto leading-relaxed">Authorization: your-api-key-here</pre>
			<p class="text-sm text-gray-500 dark:text-gray-400">
				<strong>Note:</strong> <code class="text-xs bg-gray-100 dark:bg-gray-800 px-1 py-0.5 rounded font-mono">read_only</code> keys can only use GET endpoints.
				POST endpoints require an <code class="text-xs bg-gray-100 dark:bg-gray-800 px-1 py-0.5 rounded font-mono">edit</code> key.
			</p>
			<p class="text-sm text-gray-500 dark:text-gray-400">
				A missing or invalid key answers <strong>401</strong>. Two different rejections answer
				<strong>403</strong>, told apart by <code class="text-xs bg-gray-100 dark:bg-gray-800 px-1 py-0.5 rounded font-mono">data.code</code>
				in the error body: a read-only key on a POST
				(<code class="text-xs bg-gray-100 dark:bg-gray-800 px-1 py-0.5 rounded font-mono">read_only_key</code>), and a suspended
				account (<code class="text-xs bg-gray-100 dark:bg-gray-800 px-1 py-0.5 rounded font-mono">account_suspended</code>, which also
				carries <code class="text-xs bg-gray-100 dark:bg-gray-800 px-1 py-0.5 rounded font-mono">suspendedUntil</code> as epoch
				milliseconds). A suspension applies to every key on the account and to the web session alike; retrying or
				re-authenticating will not clear it.
			</p>
			<pre class="bg-gray-100 dark:bg-gray-800 rounded p-3 text-xs overflow-x-auto leading-relaxed">{{ suspendedErrorShape }}</pre>
			<p class="text-sm text-gray-500 dark:text-gray-400">
				Response objects use <strong>PascalCase</strong> field names. POST request bodies use
				<strong>camelCase</strong>. POST endpoints return an
				<code class="text-xs bg-gray-100 dark:bg-gray-800 px-1 py-0.5 rounded font-mono">ActionResult</code>:
			</p>
			<pre class="bg-gray-100 dark:bg-gray-800 rounded p-3 text-xs overflow-x-auto leading-relaxed">{{ actionResultShape }}</pre>
		</section>

		<!-- Validation -->
		<section id="validation" class="space-y-4 scroll-mt-6">
			<div class="text-2xl font-semibold border-b pb-2">Validation</div>
			<p class="text-sm text-gray-600 dark:text-gray-400">
				Buckets, tags and goals share a name, code and color, and the rules below are enforced by the
				server on both create and edit. A rejected write returns
				<code class="text-xs bg-gray-100 dark:bg-gray-800 px-1 py-0.5 rounded font-mono">Success: false</code>
				with the reason in <code class="text-xs bg-gray-100 dark:bg-gray-800 px-1 py-0.5 rounded font-mono">Message</code>
				(HTTP 200 — check the field, not the status code).
			</p>
			<pre class="bg-gray-100 dark:bg-gray-800 rounded p-3 text-xs overflow-x-auto leading-relaxed">{{ validationRules }}</pre>
			<p class="text-sm text-gray-500 dark:text-gray-400">
				Values are normalized before they are stored, so a difference in spelling is corrected rather than
				refused: names are trimmed, codes are upper-cased, and colors are lower-cased with
				<code class="text-xs bg-gray-100 dark:bg-gray-800 px-1 py-0.5 rounded font-mono">#abc</code> expanded to
				<code class="text-xs bg-gray-100 dark:bg-gray-800 px-1 py-0.5 rounded font-mono">#aabbcc</code>. What you
				read back is the normalized value.
			</p>
			<p class="text-sm text-gray-500 dark:text-gray-400">
				Where an endpoint marks a field optional (<code class="text-xs bg-gray-100 dark:bg-gray-800 px-1 py-0.5 rounded font-mono">tag/edit</code>),
				leaving it out keeps the stored value. Sending it as
				<code class="text-xs bg-gray-100 dark:bg-gray-800 px-1 py-0.5 rounded font-mono">null</code> is not the same
				thing: that is a value, and it is validated like any other. On
				<code class="text-xs bg-gray-100 dark:bg-gray-800 px-1 py-0.5 rounded font-mono">goal/edit</code> every field
				is required — the edit versions the goal from the body it is given, so an omitted
				<code class="text-xs bg-gray-100 dark:bg-gray-800 px-1 py-0.5 rounded font-mono">favorite</code> would clear
				the flag rather than keep it, and is refused instead.
			</p>
			<p class="text-sm text-gray-500 dark:text-gray-400">
				<strong>Rows written before these rules existed are not rewritten.</strong> On an edit, a name, code or
				color submitted exactly as it is already stored is accepted even if it breaks a rule above, so reading a
				row and posting it back with one field changed always works. Any field you actually change has to satisfy
				the rule.
			</p>
		</section>

		<!-- Buckets -->
		<section id="buckets" class="space-y-4 scroll-mt-6">
			<div class="text-2xl font-semibold border-b pb-2">Buckets</div>
			<p class="text-sm text-gray-500 dark:text-gray-400">Categories for time entries. Each has a short code, a display name, and a color.</p>

			<div class="border border-gray-200 dark:border-gray-700 rounded-lg overflow-hidden">
				<div class="flex items-center gap-3 px-4 py-3 bg-gray-50 dark:bg-gray-800/50">
					<span class="text-xs font-bold font-mono px-2 py-1 rounded bg-green-100 text-green-800 dark:bg-green-900 dark:text-green-200">GET</span>
					<span class="font-mono text-sm font-medium">/api/bucket/all</span>
				</div>
				<div class="px-4 py-3 space-y-3">
					<p class="text-sm text-gray-600 dark:text-gray-400">Get all active buckets</p>
					<div class="text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">Response</div>
					<pre class="bg-gray-100 dark:bg-gray-800 rounded p-3 text-xs overflow-x-auto leading-relaxed">{{ bucketShape }}[]</pre>
				</div>
			</div>

			<div class="border border-gray-200 dark:border-gray-700 rounded-lg overflow-hidden">
				<div class="flex items-center gap-3 px-4 py-3 bg-gray-50 dark:bg-gray-800/50">
					<span class="text-xs font-bold font-mono px-2 py-1 rounded bg-green-100 text-green-800 dark:bg-green-900 dark:text-green-200">GET</span>
					<span class="font-mono text-sm font-medium">/api/bucket/alldeleted</span>
				</div>
				<div class="px-4 py-3 space-y-3">
					<p class="text-sm text-gray-600 dark:text-gray-400">Get all soft-deleted buckets</p>
					<div class="text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">Response</div>
					<pre class="bg-gray-100 dark:bg-gray-800 rounded p-3 text-xs overflow-x-auto leading-relaxed">{{ bucketShape }}[]</pre>
				</div>
			</div>

			<div class="border border-gray-200 dark:border-gray-700 rounded-lg overflow-hidden">
				<div class="flex items-center gap-3 px-4 py-3 bg-gray-50 dark:bg-gray-800/50">
					<span class="text-xs font-bold font-mono px-2 py-1 rounded bg-green-100 text-green-800 dark:bg-green-900 dark:text-green-200">GET</span>
					<span class="font-mono text-sm font-medium">/api/bucket/[id]</span>
				</div>
				<div class="px-4 py-3 space-y-3">
					<p class="text-sm text-gray-600 dark:text-gray-400">Get a single bucket by ID</p>
					<div class="text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">Response</div>
					<pre class="bg-gray-100 dark:bg-gray-800 rounded p-3 text-xs overflow-x-auto leading-relaxed">{{ bucketShape }}</pre>
				</div>
			</div>

			<div class="border border-gray-200 dark:border-gray-700 rounded-lg overflow-hidden">
				<div class="flex items-center gap-3 px-4 py-3 bg-gray-50 dark:bg-gray-800/50">
					<span class="text-xs font-bold font-mono px-2 py-1 rounded bg-green-100 text-green-800 dark:bg-green-900 dark:text-green-200">GET</span>
					<span class="font-mono text-sm font-medium">/api/bucket/totals</span>
				</div>
				<div class="px-4 py-3 space-y-3">
					<p class="text-sm text-gray-600 dark:text-gray-400">Get total logged duration per bucket over a date range</p>
					<p class="text-sm text-gray-500 dark:text-gray-400">Both query parameters are required; the range is interpreted in your timezone (start of <code class="text-xs bg-gray-100 dark:bg-gray-800 px-1 py-0.5 rounded font-mono">startDate</code> through end of <code class="text-xs bg-gray-100 dark:bg-gray-800 px-1 py-0.5 rounded font-mono">endDate</code>). Returns an empty list if either parameter is missing or invalid.</p>
					<div class="text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">Query Parameters</div>
					<pre class="bg-gray-100 dark:bg-gray-800 rounded p-3 text-xs overflow-x-auto leading-relaxed">{{ dateRangeQuery }}</pre>
					<div class="text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">Response</div>
					<pre class="bg-gray-100 dark:bg-gray-800 rounded p-3 text-xs overflow-x-auto leading-relaxed">{{ bucketTotalShape }}[]</pre>
				</div>
			</div>

			<div class="border border-gray-200 dark:border-gray-700 rounded-lg overflow-hidden">
				<div class="flex items-center gap-3 px-4 py-3 bg-gray-50 dark:bg-gray-800/50">
					<span class="text-xs font-bold font-mono px-2 py-1 rounded bg-blue-100 text-blue-800 dark:bg-blue-900 dark:text-blue-200">POST</span>
					<span class="font-mono text-sm font-medium">/api/bucket/create</span>
					<span class="ml-auto text-xs text-amber-600 dark:text-amber-400 font-medium">edit key required</span>
				</div>
				<div class="px-4 py-3 space-y-3">
					<p class="text-sm text-gray-600 dark:text-gray-400">Create a bucket</p>
					<div class="text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">Request Body</div>
					<pre class="bg-gray-100 dark:bg-gray-800 rounded p-3 text-xs overflow-x-auto leading-relaxed">{{ bucketCreateShape }}</pre>
				</div>
			</div>

			<div class="border border-gray-200 dark:border-gray-700 rounded-lg overflow-hidden">
				<div class="flex items-center gap-3 px-4 py-3 bg-gray-50 dark:bg-gray-800/50">
					<span class="text-xs font-bold font-mono px-2 py-1 rounded bg-blue-100 text-blue-800 dark:bg-blue-900 dark:text-blue-200">POST</span>
					<span class="font-mono text-sm font-medium">/api/bucket/edit</span>
					<span class="ml-auto text-xs text-amber-600 dark:text-amber-400 font-medium">edit key required</span>
				</div>
				<div class="px-4 py-3 space-y-3">
					<p class="text-sm text-gray-600 dark:text-gray-400">Edit a bucket</p>
					<div class="text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">Request Body</div>
					<pre class="bg-gray-100 dark:bg-gray-800 rounded p-3 text-xs overflow-x-auto leading-relaxed">{{ bucketEditShape }}</pre>
				</div>
			</div>

			<div class="border border-gray-200 dark:border-gray-700 rounded-lg overflow-hidden">
				<div class="flex items-center gap-3 px-4 py-3 bg-gray-50 dark:bg-gray-800/50">
					<span class="text-xs font-bold font-mono px-2 py-1 rounded bg-blue-100 text-blue-800 dark:bg-blue-900 dark:text-blue-200">POST</span>
					<span class="font-mono text-sm font-medium">/api/bucket/delete</span>
					<span class="ml-auto text-xs text-amber-600 dark:text-amber-400 font-medium">edit key required</span>
				</div>
				<div class="px-4 py-3 space-y-3">
					<p class="text-sm text-gray-600 dark:text-gray-400">Soft-delete a bucket</p>
					<div class="text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">Request Body</div>
					<pre class="bg-gray-100 dark:bg-gray-800 rounded p-3 text-xs overflow-x-auto leading-relaxed">{{ idShape }}</pre>
				</div>
			</div>

			<div class="border border-gray-200 dark:border-gray-700 rounded-lg overflow-hidden">
				<div class="flex items-center gap-3 px-4 py-3 bg-gray-50 dark:bg-gray-800/50">
					<span class="text-xs font-bold font-mono px-2 py-1 rounded bg-blue-100 text-blue-800 dark:bg-blue-900 dark:text-blue-200">POST</span>
					<span class="font-mono text-sm font-medium">/api/bucket/restore</span>
					<span class="ml-auto text-xs text-amber-600 dark:text-amber-400 font-medium">edit key required</span>
				</div>
				<div class="px-4 py-3 space-y-3">
					<p class="text-sm text-gray-600 dark:text-gray-400">Restore a soft-deleted bucket</p>
					<div class="text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">Request Body</div>
					<pre class="bg-gray-100 dark:bg-gray-800 rounded p-3 text-xs overflow-x-auto leading-relaxed">{{ idShape }}</pre>
				</div>
			</div>

			<div class="border border-gray-200 dark:border-gray-700 rounded-lg overflow-hidden">
				<div class="flex items-center gap-3 px-4 py-3 bg-gray-50 dark:bg-gray-800/50">
					<span class="text-xs font-bold font-mono px-2 py-1 rounded bg-green-100 text-green-800 dark:bg-green-900 dark:text-green-200">GET</span>
					<span class="font-mono text-sm font-medium">/api/bucket/deleteimpact/[id]</span>
				</div>
				<div class="px-4 py-3 space-y-3">
					<p class="text-sm text-gray-600 dark:text-gray-400">Preview what permanently deleting a soft-deleted bucket would remove. Returns <code class="text-xs bg-gray-100 dark:bg-gray-800 px-1 py-0.5 rounded font-mono">null</code> unless the bucket is yours and soft-deleted.</p>
					<div class="text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">Response</div>
					<pre class="bg-gray-100 dark:bg-gray-800 rounded p-3 text-xs overflow-x-auto leading-relaxed">{{ bucketDeleteImpactShape }}</pre>
				</div>
			</div>

			<div class="border border-gray-200 dark:border-gray-700 rounded-lg overflow-hidden">
				<div class="flex items-center gap-3 px-4 py-3 bg-gray-50 dark:bg-gray-800/50">
					<span class="text-xs font-bold font-mono px-2 py-1 rounded bg-blue-100 text-blue-800 dark:bg-blue-900 dark:text-blue-200">POST</span>
					<span class="font-mono text-sm font-medium">/api/bucket/permanentdelete</span>
					<span class="ml-auto text-xs text-amber-600 dark:text-amber-400 font-medium">edit key required</span>
				</div>
				<div class="px-4 py-3 space-y-3">
					<p class="text-sm text-gray-600 dark:text-gray-400">Permanently delete a soft-deleted bucket. Irreversible: also deletes the bucket's entries (and their tags), the running flow if it uses the bucket, its goal links, and cached day-record data. The bucket must be soft-deleted first.</p>
					<div class="text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">Request Body</div>
					<pre class="bg-gray-100 dark:bg-gray-800 rounded p-3 text-xs overflow-x-auto leading-relaxed">{{ idShape }}</pre>
				</div>
			</div>
		</section>

		<!-- Entries -->
		<section id="entries" class="space-y-4 scroll-mt-6">
			<div class="text-2xl font-semibold border-b pb-2">Entries</div>
			<p class="text-sm text-gray-500 dark:text-gray-400">Completed time blocks with a start and end Unix timestamp (seconds).</p>

			<div class="border border-gray-200 dark:border-gray-700 rounded-lg overflow-hidden">
				<div class="flex items-center gap-3 px-4 py-3 bg-gray-50 dark:bg-gray-800/50">
					<span class="text-xs font-bold font-mono px-2 py-1 rounded bg-green-100 text-green-800 dark:bg-green-900 dark:text-green-200">GET</span>
					<span class="font-mono text-sm font-medium">/api/entry/[id]</span>
				</div>
				<div class="px-4 py-3 space-y-3">
					<p class="text-sm text-gray-600 dark:text-gray-400">Get a single entry by ID</p>
					<div class="text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">Response</div>
					<pre class="bg-gray-100 dark:bg-gray-800 rounded p-3 text-xs overflow-x-auto leading-relaxed">{{ editEntryShape }}</pre>
				</div>
			</div>

			<div class="border border-gray-200 dark:border-gray-700 rounded-lg overflow-hidden">
				<div class="flex items-center gap-3 px-4 py-3 bg-gray-50 dark:bg-gray-800/50">
					<span class="text-xs font-bold font-mono px-2 py-1 rounded bg-green-100 text-green-800 dark:bg-green-900 dark:text-green-200">GET</span>
					<span class="font-mono text-sm font-medium">/api/entry/today</span>
				</div>
				<div class="px-4 py-3 space-y-3">
					<p class="text-sm text-gray-600 dark:text-gray-400">Get today's completed entries</p>
					<p class="text-sm text-gray-500 dark:text-gray-400">Bounded to the current day in your timezone setting — entries dated in the future are not included. Which end of an entry decides the day comes from your entry-split setting: <code class="text-xs bg-gray-100 dark:bg-gray-800 px-1 py-0.5 rounded font-mono">end_time</code> and <code class="text-xs bg-gray-100 dark:bg-gray-800 px-1 py-0.5 rounded font-mono">start_time</code> match on that end, while <code class="text-xs bg-gray-100 dark:bg-gray-800 px-1 py-0.5 rounded font-mono">split_time</code> returns anything overlapping today with its <code class="text-xs bg-gray-100 dark:bg-gray-800 px-1 py-0.5 rounded font-mono">StartTime</code>/<code class="text-xs bg-gray-100 dark:bg-gray-800 px-1 py-0.5 rounded font-mono">EndTime</code> clamped to the day. Does not include the running flow.</p>
					<div class="text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">Response</div>
					<pre class="bg-gray-100 dark:bg-gray-800 rounded p-3 text-xs overflow-x-auto leading-relaxed">{{ entryViewShape }}[]</pre>
				</div>
			</div>

			<div class="border border-gray-200 dark:border-gray-700 rounded-lg overflow-hidden">
				<div class="flex items-center gap-3 px-4 py-3 bg-gray-50 dark:bg-gray-800/50">
					<span class="text-xs font-bold font-mono px-2 py-1 rounded bg-green-100 text-green-800 dark:bg-green-900 dark:text-green-200">GET</span>
					<span class="font-mono text-sm font-medium">/api/entry/summary</span>
				</div>
				<div class="px-4 py-3 space-y-3">
					<p class="text-sm text-gray-600 dark:text-gray-400">Get entries for a time range</p>
					<p class="text-sm text-gray-500 dark:text-gray-400">
						Priority: <code class="text-xs bg-gray-100 dark:bg-gray-800 px-1 py-0.5 rounded font-mono">date</code> → <code class="text-xs bg-gray-100 dark:bg-gray-800 px-1 py-0.5 rounded font-mono">startTime</code>/<code class="text-xs bg-gray-100 dark:bg-gray-800 px-1 py-0.5 rounded font-mono">endTime</code> → current day.
						Returns completed entries only — the running flow is never included, even when the range covers today. Use <code class="text-xs bg-gray-100 dark:bg-gray-800 px-1 py-0.5 rounded font-mono">/api/flow/current</code> for that. Every <code class="text-xs bg-gray-100 dark:bg-gray-800 px-1 py-0.5 rounded font-mono">Id</code> is an entry id, safe to pass to the entry edit/split/delete endpoints.
					</p>
					<div class="text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">Query Parameters</div>
					<pre class="bg-gray-100 dark:bg-gray-800 rounded p-3 text-xs overflow-x-auto leading-relaxed">{{ entrySummaryQuery }}</pre>
					<div class="text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">Response</div>
					<pre class="bg-gray-100 dark:bg-gray-800 rounded p-3 text-xs overflow-x-auto leading-relaxed">{{ entryViewShape }}[]</pre>
				</div>
			</div>

			<div class="border border-gray-200 dark:border-gray-700 rounded-lg overflow-hidden">
				<div class="flex items-center gap-3 px-4 py-3 bg-gray-50 dark:bg-gray-800/50">
					<span class="text-xs font-bold font-mono px-2 py-1 rounded bg-green-100 text-green-800 dark:bg-green-900 dark:text-green-200">GET</span>
					<span class="font-mono text-sm font-medium">/api/entry/heatmap</span>
				</div>
				<div class="px-4 py-3 space-y-3">
					<p class="text-sm text-gray-600 dark:text-gray-400">Get an hourly activity heatmap over a date range</p>
					<p class="text-sm text-gray-500 dark:text-gray-400">For each day-of-week / hour-of-day slot, returns the bucket with the most logged time. Both query parameters are required; the range is interpreted in your timezone (start of <code class="text-xs bg-gray-100 dark:bg-gray-800 px-1 py-0.5 rounded font-mono">startDate</code> through end of <code class="text-xs bg-gray-100 dark:bg-gray-800 px-1 py-0.5 rounded font-mono">endDate</code>). Returns an empty heatmap if either parameter is missing or invalid.</p>
					<div class="text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">Query Parameters</div>
					<pre class="bg-gray-100 dark:bg-gray-800 rounded p-3 text-xs overflow-x-auto leading-relaxed">{{ dateRangeQuery }}</pre>
					<div class="text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">Response</div>
					<pre class="bg-gray-100 dark:bg-gray-800 rounded p-3 text-xs overflow-x-auto leading-relaxed">{{ heatmapShape }}</pre>
				</div>
			</div>

			<div class="border border-gray-200 dark:border-gray-700 rounded-lg overflow-hidden">
				<div class="flex items-center gap-3 px-4 py-3 bg-gray-50 dark:bg-gray-800/50">
					<span class="text-xs font-bold font-mono px-2 py-1 rounded bg-blue-100 text-blue-800 dark:bg-blue-900 dark:text-blue-200">POST</span>
					<span class="font-mono text-sm font-medium">/api/entry/create</span>
					<span class="ml-auto text-xs text-amber-600 dark:text-amber-400 font-medium">edit key required</span>
				</div>
				<div class="px-4 py-3 space-y-3">
					<p class="text-sm text-gray-600 dark:text-gray-400">Create an entry manually</p>
					<p class="text-sm text-gray-500 dark:text-gray-400">Creates a completed entry directly, without a flow. On success the <code class="text-xs bg-gray-100 dark:bg-gray-800 px-1 py-0.5 rounded font-mono">ResponseObject</code> is the new entry's ID.</p>
					<div class="text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">Request Body</div>
					<pre class="bg-gray-100 dark:bg-gray-800 rounded p-3 text-xs overflow-x-auto leading-relaxed">{{ entryCreateShape }}</pre>
				</div>
			</div>

			<div class="border border-gray-200 dark:border-gray-700 rounded-lg overflow-hidden">
				<div class="flex items-center gap-3 px-4 py-3 bg-gray-50 dark:bg-gray-800/50">
					<span class="text-xs font-bold font-mono px-2 py-1 rounded bg-blue-100 text-blue-800 dark:bg-blue-900 dark:text-blue-200">POST</span>
					<span class="font-mono text-sm font-medium">/api/entry/edit</span>
					<span class="ml-auto text-xs text-amber-600 dark:text-amber-400 font-medium">edit key required</span>
				</div>
				<div class="px-4 py-3 space-y-3">
					<p class="text-sm text-gray-600 dark:text-gray-400">Edit an entry</p>
					<p class="text-sm text-gray-500 dark:text-gray-400">Omitted fields keep their existing values. <code class="text-xs bg-gray-100 dark:bg-gray-800 px-1 py-0.5 rounded font-mono">newTags</code> replaces all existing tags on the entry.</p>
					<div class="text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">Request Body</div>
					<pre class="bg-gray-100 dark:bg-gray-800 rounded p-3 text-xs overflow-x-auto leading-relaxed">{{ entryEditShape }}</pre>
				</div>
			</div>

			<div class="border border-gray-200 dark:border-gray-700 rounded-lg overflow-hidden">
				<div class="flex items-center gap-3 px-4 py-3 bg-gray-50 dark:bg-gray-800/50">
					<span class="text-xs font-bold font-mono px-2 py-1 rounded bg-blue-100 text-blue-800 dark:bg-blue-900 dark:text-blue-200">POST</span>
					<span class="font-mono text-sm font-medium">/api/entry/split</span>
					<span class="ml-auto text-xs text-amber-600 dark:text-amber-400 font-medium">edit key required</span>
				</div>
				<div class="px-4 py-3 space-y-3">
					<p class="text-sm text-gray-600 dark:text-gray-400">Split an entry into two</p>
					<p class="text-sm text-gray-500 dark:text-gray-400">Deletes the original and creates two new entries. Tags are copied to both halves.</p>
					<div class="text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">Request Body</div>
					<pre class="bg-gray-100 dark:bg-gray-800 rounded p-3 text-xs overflow-x-auto leading-relaxed">{{ entrySplitShape }}</pre>
				</div>
			</div>

			<div class="border border-gray-200 dark:border-gray-700 rounded-lg overflow-hidden">
				<div class="flex items-center gap-3 px-4 py-3 bg-gray-50 dark:bg-gray-800/50">
					<span class="text-xs font-bold font-mono px-2 py-1 rounded bg-blue-100 text-blue-800 dark:bg-blue-900 dark:text-blue-200">POST</span>
					<span class="font-mono text-sm font-medium">/api/entry/delete</span>
					<span class="ml-auto text-xs text-amber-600 dark:text-amber-400 font-medium">edit key required</span>
				</div>
				<div class="px-4 py-3 space-y-3">
					<p class="text-sm text-gray-600 dark:text-gray-400">Delete an entry</p>
					<div class="text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">Request Body</div>
					<pre class="bg-gray-100 dark:bg-gray-800 rounded p-3 text-xs overflow-x-auto leading-relaxed">{{ idShape }}</pre>
				</div>
			</div>
		</section>

		<!-- Flow -->
		<section id="flow" class="space-y-4 scroll-mt-6">
			<div class="text-2xl font-semibold border-b pb-2">Flow</div>
			<p class="text-sm text-gray-500 dark:text-gray-400">The currently running timer session. Only one flow can be active at a time.</p>

			<div class="border border-gray-200 dark:border-gray-700 rounded-lg overflow-hidden">
				<div class="flex items-center gap-3 px-4 py-3 bg-gray-50 dark:bg-gray-800/50">
					<span class="text-xs font-bold font-mono px-2 py-1 rounded bg-green-100 text-green-800 dark:bg-green-900 dark:text-green-200">GET</span>
					<span class="font-mono text-sm font-medium">/api/flow/current</span>
				</div>
				<div class="px-4 py-3 space-y-3">
					<p class="text-sm text-gray-600 dark:text-gray-400">Get the current running flow</p>
					<p class="text-sm text-gray-500 dark:text-gray-400">Returns <code class="text-xs bg-gray-100 dark:bg-gray-800 px-1 py-0.5 rounded font-mono">IsRunning: false</code> with all other fields null when no flow is active.</p>
					<div class="text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">Response</div>
					<pre class="bg-gray-100 dark:bg-gray-800 rounded p-3 text-xs overflow-x-auto leading-relaxed">{{ flowCurrentShape }}</pre>
				</div>
			</div>

			<div class="border border-gray-200 dark:border-gray-700 rounded-lg overflow-hidden">
				<div class="flex items-center gap-3 px-4 py-3 bg-gray-50 dark:bg-gray-800/50">
					<span class="text-xs font-bold font-mono px-2 py-1 rounded bg-blue-100 text-blue-800 dark:bg-blue-900 dark:text-blue-200">POST</span>
					<span class="font-mono text-sm font-medium">/api/flow/new</span>
					<span class="ml-auto text-xs text-amber-600 dark:text-amber-400 font-medium">edit key required</span>
				</div>
				<div class="px-4 py-3 space-y-3">
					<p class="text-sm text-gray-600 dark:text-gray-400">Start a new flow</p>
					<p class="text-sm text-gray-500 dark:text-gray-400">If a flow is already running, it is saved as a completed entry before the new one starts. Provide either <code class="text-xs bg-gray-100 dark:bg-gray-800 px-1 py-0.5 rounded font-mono">timeBucketId</code> or <code class="text-xs bg-gray-100 dark:bg-gray-800 px-1 py-0.5 rounded font-mono">code</code>.</p>
					<p class="text-sm text-gray-500 dark:text-gray-400">An account has at most one flow. If two starts arrive at the same moment only one takes effect; the other returns <code class="text-xs bg-gray-100 dark:bg-gray-800 px-1 py-0.5 rounded font-mono">Success: false</code> rather than creating a second, unreachable flow.</p>
					<div class="text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">Request Body</div>
					<pre class="bg-gray-100 dark:bg-gray-800 rounded p-3 text-xs overflow-x-auto leading-relaxed">{{ flowNewShape }}</pre>
				</div>
			</div>

			<div class="border border-gray-200 dark:border-gray-700 rounded-lg overflow-hidden">
				<div class="flex items-center gap-3 px-4 py-3 bg-gray-50 dark:bg-gray-800/50">
					<span class="text-xs font-bold font-mono px-2 py-1 rounded bg-blue-100 text-blue-800 dark:bg-blue-900 dark:text-blue-200">POST</span>
					<span class="font-mono text-sm font-medium">/api/flow/replace</span>
					<span class="ml-auto text-xs text-amber-600 dark:text-amber-400 font-medium">edit key required</span>
				</div>
				<div class="px-4 py-3 space-y-3">
					<p class="text-sm text-gray-600 dark:text-gray-400">Replace the current flow without saving it</p>
					<p class="text-sm text-gray-500 dark:text-gray-400">Updates the current flow in-place — the previous flow is discarded, not saved as an entry. When <code class="text-xs bg-gray-100 dark:bg-gray-800 px-1 py-0.5 rounded font-mono">newTags</code> is provided, all existing flow tags are replaced with it; an empty list clears them, and an omitted field leaves them unchanged.</p>
					<div class="text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">Request Body</div>
					<pre class="bg-gray-100 dark:bg-gray-800 rounded p-3 text-xs overflow-x-auto leading-relaxed">{{ flowReplaceShape }}</pre>
				</div>
			</div>

			<div class="border border-gray-200 dark:border-gray-700 rounded-lg overflow-hidden">
				<div class="flex items-center gap-3 px-4 py-3 bg-gray-50 dark:bg-gray-800/50">
					<span class="text-xs font-bold font-mono px-2 py-1 rounded bg-blue-100 text-blue-800 dark:bg-blue-900 dark:text-blue-200">POST</span>
					<span class="font-mono text-sm font-medium">/api/flow/split</span>
					<span class="ml-auto text-xs text-amber-600 dark:text-amber-400 font-medium">edit key required</span>
				</div>
				<div class="px-4 py-3 space-y-3">
					<p class="text-sm text-gray-600 dark:text-gray-400">Split the current flow at a point in time</p>
					<p class="text-sm text-gray-500 dark:text-gray-400">Saves the portion before the split as a completed entry, then continues the flow from the split point. Provide either <code class="text-xs bg-gray-100 dark:bg-gray-800 px-1 py-0.5 rounded font-mono">splitTimestamp</code> or <code class="text-xs bg-gray-100 dark:bg-gray-800 px-1 py-0.5 rounded font-mono">splitTimeAgo</code>, not both.</p>
					<div class="text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">Request Body</div>
					<pre class="bg-gray-100 dark:bg-gray-800 rounded p-3 text-xs overflow-x-auto leading-relaxed">{{ flowSplitShape }}</pre>
				</div>
			</div>

			<div class="border border-gray-200 dark:border-gray-700 rounded-lg overflow-hidden">
				<div class="flex items-center gap-3 px-4 py-3 bg-gray-50 dark:bg-gray-800/50">
					<span class="text-xs font-bold font-mono px-2 py-1 rounded bg-blue-100 text-blue-800 dark:bg-blue-900 dark:text-blue-200">POST</span>
					<span class="font-mono text-sm font-medium">/api/flow/stop</span>
					<span class="ml-auto text-xs text-amber-600 dark:text-amber-400 font-medium">edit key required</span>
				</div>
				<div class="px-4 py-3 space-y-3">
					<p class="text-sm text-gray-600 dark:text-gray-400">Stop the current flow</p>
					<p class="text-sm text-gray-500 dark:text-gray-400">Saves the flow as a completed entry. No request body needed.</p>
					<p class="text-sm text-gray-500 dark:text-gray-400">Returns <code class="text-xs bg-gray-100 dark:bg-gray-800 px-1 py-0.5 rounded font-mono">Success: false</code> when there was no flow left to stop — including when a request arriving at the same moment stopped it first, so a retried or double-tapped stop cannot bank the same time twice.</p>
				</div>
			</div>

			<div class="border border-gray-200 dark:border-gray-700 rounded-lg overflow-hidden">
				<div class="flex items-center gap-3 px-4 py-3 bg-gray-50 dark:bg-gray-800/50">
					<span class="text-xs font-bold font-mono px-2 py-1 rounded bg-blue-100 text-blue-800 dark:bg-blue-900 dark:text-blue-200">POST</span>
					<span class="font-mono text-sm font-medium">/api/flow/add-tag</span>
					<span class="ml-auto text-xs text-amber-600 dark:text-amber-400 font-medium">edit key required</span>
				</div>
				<div class="px-4 py-3 space-y-3">
					<p class="text-sm text-gray-600 dark:text-gray-400">Add a tag to the current flow</p>
					<p class="text-sm text-gray-500 dark:text-gray-400">Identify the tag by <code class="text-xs bg-gray-100 dark:bg-gray-800 px-1 py-0.5 rounded font-mono">tagId</code> or <code class="text-xs bg-gray-100 dark:bg-gray-800 px-1 py-0.5 rounded font-mono">code</code>. Fails if no flow is running or the tag isn't found; a no-op if the tag is already on the flow.</p>
					<div class="text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">Request Body</div>
					<pre class="bg-gray-100 dark:bg-gray-800 rounded p-3 text-xs overflow-x-auto leading-relaxed">{{ flowAddTagShape }}</pre>
				</div>
			</div>

			<div class="border border-gray-200 dark:border-gray-700 rounded-lg overflow-hidden">
				<div class="flex items-center gap-3 px-4 py-3 bg-gray-50 dark:bg-gray-800/50">
					<span class="text-xs font-bold font-mono px-2 py-1 rounded bg-blue-100 text-blue-800 dark:bg-blue-900 dark:text-blue-200">POST</span>
					<span class="font-mono text-sm font-medium">/api/flow/clear-tags</span>
					<span class="ml-auto text-xs text-amber-600 dark:text-amber-400 font-medium">edit key required</span>
				</div>
				<div class="px-4 py-3 space-y-3">
					<p class="text-sm text-gray-600 dark:text-gray-400">Clear all tags from the current flow</p>
					<p class="text-sm text-gray-500 dark:text-gray-400">Removes every tag from the running flow. Fails if no flow is running. No request body needed.</p>
				</div>
			</div>
		</section>

		<!-- Tags -->
		<section id="tags" class="space-y-4 scroll-mt-6">
			<div class="text-2xl font-semibold border-b pb-2">Tags</div>
			<p class="text-sm text-gray-500 dark:text-gray-400">Tags can be applied to entries and flows. Pass tag IDs via the <code class="text-xs bg-gray-100 dark:bg-gray-800 px-1 py-0.5 rounded font-mono">newTags</code> field on entry/flow endpoints.</p>

			<div class="border border-gray-200 dark:border-gray-700 rounded-lg overflow-hidden">
				<div class="flex items-center gap-3 px-4 py-3 bg-gray-50 dark:bg-gray-800/50">
					<span class="text-xs font-bold font-mono px-2 py-1 rounded bg-green-100 text-green-800 dark:bg-green-900 dark:text-green-200">GET</span>
					<span class="font-mono text-sm font-medium">/api/tag/all</span>
				</div>
				<div class="px-4 py-3 space-y-3">
					<p class="text-sm text-gray-600 dark:text-gray-400">Get all tags</p>
					<div class="text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">Response</div>
					<pre class="bg-gray-100 dark:bg-gray-800 rounded p-3 text-xs overflow-x-auto leading-relaxed">{{ tagShape }}[]</pre>
				</div>
			</div>

			<div class="border border-gray-200 dark:border-gray-700 rounded-lg overflow-hidden">
				<div class="flex items-center gap-3 px-4 py-3 bg-gray-50 dark:bg-gray-800/50">
					<span class="text-xs font-bold font-mono px-2 py-1 rounded bg-green-100 text-green-800 dark:bg-green-900 dark:text-green-200">GET</span>
					<span class="font-mono text-sm font-medium">/api/tag/[id]</span>
				</div>
				<div class="px-4 py-3 space-y-3">
					<p class="text-sm text-gray-600 dark:text-gray-400">Get a single tag by ID</p>
					<div class="text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">Response</div>
					<pre class="bg-gray-100 dark:bg-gray-800 rounded p-3 text-xs overflow-x-auto leading-relaxed">{{ tagShape }}</pre>
				</div>
			</div>

			<div class="border border-gray-200 dark:border-gray-700 rounded-lg overflow-hidden">
				<div class="flex items-center gap-3 px-4 py-3 bg-gray-50 dark:bg-gray-800/50">
					<span class="text-xs font-bold font-mono px-2 py-1 rounded bg-blue-100 text-blue-800 dark:bg-blue-900 dark:text-blue-200">POST</span>
					<span class="font-mono text-sm font-medium">/api/tag/create</span>
					<span class="ml-auto text-xs text-amber-600 dark:text-amber-400 font-medium">edit key required</span>
				</div>
				<div class="px-4 py-3 space-y-3">
					<p class="text-sm text-gray-600 dark:text-gray-400">Create a tag</p>
					<div class="text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">Request Body</div>
					<pre class="bg-gray-100 dark:bg-gray-800 rounded p-3 text-xs overflow-x-auto leading-relaxed">{{ tagCreateShape }}</pre>
				</div>
			</div>

			<div class="border border-gray-200 dark:border-gray-700 rounded-lg overflow-hidden">
				<div class="flex items-center gap-3 px-4 py-3 bg-gray-50 dark:bg-gray-800/50">
					<span class="text-xs font-bold font-mono px-2 py-1 rounded bg-blue-100 text-blue-800 dark:bg-blue-900 dark:text-blue-200">POST</span>
					<span class="font-mono text-sm font-medium">/api/tag/edit</span>
					<span class="ml-auto text-xs text-amber-600 dark:text-amber-400 font-medium">edit key required</span>
				</div>
				<div class="px-4 py-3 space-y-3">
					<p class="text-sm text-gray-600 dark:text-gray-400">Edit a tag</p>
					<p class="text-sm text-gray-500 dark:text-gray-400">Omitted fields keep their existing values.</p>
					<div class="text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">Request Body</div>
					<pre class="bg-gray-100 dark:bg-gray-800 rounded p-3 text-xs overflow-x-auto leading-relaxed">{{ tagEditShape }}</pre>
				</div>
			</div>

			<div class="border border-gray-200 dark:border-gray-700 rounded-lg overflow-hidden">
				<div class="flex items-center gap-3 px-4 py-3 bg-gray-50 dark:bg-gray-800/50">
					<span class="text-xs font-bold font-mono px-2 py-1 rounded bg-blue-100 text-blue-800 dark:bg-blue-900 dark:text-blue-200">POST</span>
					<span class="font-mono text-sm font-medium">/api/tag/delete</span>
					<span class="ml-auto text-xs text-amber-600 dark:text-amber-400 font-medium">edit key required</span>
				</div>
				<div class="px-4 py-3 space-y-3">
					<p class="text-sm text-gray-600 dark:text-gray-400">Delete a tag</p>
					<p class="text-sm text-gray-500 dark:text-gray-400">Removes the tag from all entries and flows before deleting.</p>
					<div class="text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">Request Body</div>
					<pre class="bg-gray-100 dark:bg-gray-800 rounded p-3 text-xs overflow-x-auto leading-relaxed">{{ idShape }}</pre>
				</div>
			</div>
		</section>

		<!-- Goals -->
		<section id="goals" class="space-y-4 scroll-mt-6">
			<div class="text-2xl font-semibold border-b pb-2">Goals</div>
			<p class="text-sm text-gray-500 dark:text-gray-400">Time targets associated with one or more buckets. A goal carries a list of bucket IDs and a list of ranges (per-day-type minimum/maximum durations).</p>

			<div class="border border-gray-200 dark:border-gray-700 rounded-lg overflow-hidden">
				<div class="flex items-center gap-3 px-4 py-3 bg-gray-50 dark:bg-gray-800/50">
					<span class="text-xs font-bold font-mono px-2 py-1 rounded bg-green-100 text-green-800 dark:bg-green-900 dark:text-green-200">GET</span>
					<span class="font-mono text-sm font-medium">/api/goal/all</span>
				</div>
				<div class="px-4 py-3 space-y-3">
					<p class="text-sm text-gray-600 dark:text-gray-400">Get all active goals</p>
					<div class="text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">Response</div>
					<pre class="bg-gray-100 dark:bg-gray-800 rounded p-3 text-xs overflow-x-auto leading-relaxed">{{ goalShape }}[]</pre>
				</div>
			</div>

			<div class="border border-gray-200 dark:border-gray-700 rounded-lg overflow-hidden">
				<div class="flex items-center gap-3 px-4 py-3 bg-gray-50 dark:bg-gray-800/50">
					<span class="text-xs font-bold font-mono px-2 py-1 rounded bg-green-100 text-green-800 dark:bg-green-900 dark:text-green-200">GET</span>
					<span class="font-mono text-sm font-medium">/api/goal/[id]</span>
				</div>
				<div class="px-4 py-3 space-y-3">
					<p class="text-sm text-gray-600 dark:text-gray-400">Get a single goal by ID (with its bucket IDs)</p>
					<div class="text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">Response</div>
					<pre class="bg-gray-100 dark:bg-gray-800 rounded p-3 text-xs overflow-x-auto leading-relaxed">{{ editGoalShape }}</pre>
				</div>
			</div>

			<div class="border border-gray-200 dark:border-gray-700 rounded-lg overflow-hidden">
				<div class="flex items-center gap-3 px-4 py-3 bg-gray-50 dark:bg-gray-800/50">
					<span class="text-xs font-bold font-mono px-2 py-1 rounded bg-green-100 text-green-800 dark:bg-green-900 dark:text-green-200">GET</span>
					<span class="font-mono text-sm font-medium">/api/goal/ranges/[id]</span>
				</div>
				<div class="px-4 py-3 space-y-3">
					<p class="text-sm text-gray-600 dark:text-gray-400">Get the ranges for a goal</p>
					<div class="text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">Response</div>
					<pre class="bg-gray-100 dark:bg-gray-800 rounded p-3 text-xs overflow-x-auto leading-relaxed">{{ goalRangeShape }}[]</pre>
				</div>
			</div>

			<div class="border border-gray-200 dark:border-gray-700 rounded-lg overflow-hidden">
				<div class="flex items-center gap-3 px-4 py-3 bg-gray-50 dark:bg-gray-800/50">
					<span class="text-xs font-bold font-mono px-2 py-1 rounded bg-green-100 text-green-800 dark:bg-green-900 dark:text-green-200">GET</span>
					<span class="font-mono text-sm font-medium">/api/goal/progress</span>
				</div>
				<div class="px-4 py-3 space-y-3">
					<p class="text-sm text-gray-600 dark:text-gray-400">Get today's goal progress</p>
					<p class="text-sm text-gray-500 dark:text-gray-400">Returns all active goals with today's accumulated duration and status, bounded to the current day in your timezone setting — entries dated in the future do not count towards it. Includes the running flow in totals, counting only the part of it that falls inside today.</p>
					<div class="text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">Response</div>
					<pre class="bg-gray-100 dark:bg-gray-800 rounded p-3 text-xs overflow-x-auto leading-relaxed">{{ goalProgressShape }}[]</pre>
				</div>
			</div>

			<div class="border border-gray-200 dark:border-gray-700 rounded-lg overflow-hidden">
				<div class="flex items-center gap-3 px-4 py-3 bg-gray-50 dark:bg-gray-800/50">
					<span class="text-xs font-bold font-mono px-2 py-1 rounded bg-blue-100 text-blue-800 dark:bg-blue-900 dark:text-blue-200">POST</span>
					<span class="font-mono text-sm font-medium">/api/goal/create</span>
					<span class="ml-auto text-xs text-amber-600 dark:text-amber-400 font-medium">edit key required</span>
				</div>
				<div class="px-4 py-3 space-y-3">
					<p class="text-sm text-gray-600 dark:text-gray-400">Create a goal</p>
					<p class="text-sm text-gray-500 dark:text-gray-400"><code class="text-xs bg-gray-100 dark:bg-gray-800 px-1 py-0.5 rounded font-mono">buckets</code> is a list of bucket IDs. Each entry in <code class="text-xs bg-gray-100 dark:bg-gray-800 px-1 py-0.5 rounded font-mono">goalRanges</code> uses the shape below.</p>
					<div class="text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">Request Body</div>
					<pre class="bg-gray-100 dark:bg-gray-800 rounded p-3 text-xs overflow-x-auto leading-relaxed">{{ goalCreateShape }}</pre>
				</div>
			</div>

			<div class="border border-gray-200 dark:border-gray-700 rounded-lg overflow-hidden">
				<div class="flex items-center gap-3 px-4 py-3 bg-gray-50 dark:bg-gray-800/50">
					<span class="text-xs font-bold font-mono px-2 py-1 rounded bg-blue-100 text-blue-800 dark:bg-blue-900 dark:text-blue-200">POST</span>
					<span class="font-mono text-sm font-medium">/api/goal/edit</span>
					<span class="ml-auto text-xs text-amber-600 dark:text-amber-400 font-medium">edit key required</span>
				</div>
				<div class="px-4 py-3 space-y-3">
					<p class="text-sm text-gray-600 dark:text-gray-400">Edit a goal</p>
					<p class="text-sm text-gray-500 dark:text-gray-400">Replaces the goal's buckets and ranges with the submitted values. Editing ends the current version and creates a new goal with a new ID, so refetch the goal list afterwards. Only the current version can be edited: submitting the ID of a version that has already been replaced is rejected with <code class="text-xs bg-gray-100 dark:bg-gray-800 px-1 py-0.5 rounded font-mono">Success: false</code>.</p>
					<div class="text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">Request Body</div>
					<pre class="bg-gray-100 dark:bg-gray-800 rounded p-3 text-xs overflow-x-auto leading-relaxed">{{ goalEditShape }}</pre>
				</div>
			</div>

			<div class="border border-gray-200 dark:border-gray-700 rounded-lg overflow-hidden">
				<div class="flex items-center gap-3 px-4 py-3 bg-gray-50 dark:bg-gray-800/50">
					<span class="text-xs font-bold font-mono px-2 py-1 rounded bg-blue-100 text-blue-800 dark:bg-blue-900 dark:text-blue-200">POST</span>
					<span class="font-mono text-sm font-medium">/api/goal/delete</span>
					<span class="ml-auto text-xs text-amber-600 dark:text-amber-400 font-medium">edit key required</span>
				</div>
				<div class="px-4 py-3 space-y-3">
					<p class="text-sm text-gray-600 dark:text-gray-400">Delete a goal</p>
					<div class="text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">Request Body</div>
					<pre class="bg-gray-100 dark:bg-gray-800 rounded p-3 text-xs overflow-x-auto leading-relaxed">{{ idShape }}</pre>
				</div>
			</div>
		</section>

		<!-- Goal Overrides -->
		<section id="goal-overrides" class="space-y-4 scroll-mt-6">
			<div class="text-2xl font-semibold border-b pb-2">Goal Overrides</div>
			<p class="text-sm text-gray-500 dark:text-gray-400">One-off replacements for a goal's minimum/maximum on a single day. When an override exists for a goal and date, it takes the place of the goal's range in every completion-percentage calculation for that day. At most one override may exist per goal per day.</p>

			<div class="border border-gray-200 dark:border-gray-700 rounded-lg overflow-hidden">
				<div class="flex items-center gap-3 px-4 py-3 bg-gray-50 dark:bg-gray-800/50">
					<span class="text-xs font-bold font-mono px-2 py-1 rounded bg-green-100 text-green-800 dark:bg-green-900 dark:text-green-200">GET</span>
					<span class="font-mono text-sm font-medium">/api/goaloverride/[id]</span>
				</div>
				<div class="px-4 py-3 space-y-3">
					<p class="text-sm text-gray-600 dark:text-gray-400">Get a single goal override by ID</p>
					<div class="text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">Response</div>
					<pre class="bg-gray-100 dark:bg-gray-800 rounded p-3 text-xs overflow-x-auto leading-relaxed">{{ goalOverrideShape }}</pre>
				</div>
			</div>

			<div class="border border-gray-200 dark:border-gray-700 rounded-lg overflow-hidden">
				<div class="flex items-center gap-3 px-4 py-3 bg-gray-50 dark:bg-gray-800/50">
					<span class="text-xs font-bold font-mono px-2 py-1 rounded bg-blue-100 text-blue-800 dark:bg-blue-900 dark:text-blue-200">POST</span>
					<span class="font-mono text-sm font-medium">/api/goaloverride/create</span>
					<span class="ml-auto text-xs text-amber-600 dark:text-amber-400 font-medium">edit key required</span>
				</div>
				<div class="px-4 py-3 space-y-3">
					<p class="text-sm text-gray-600 dark:text-gray-400">Create a goal override</p>
					<p class="text-sm text-gray-500 dark:text-gray-400">Fails if an override already exists for the goal on that day. On failure, <code class="text-xs bg-gray-100 dark:bg-gray-800 px-1 py-0.5 rounded font-mono">ResponseObject</code> holds a user-facing reason. The affected day's cached record is refreshed.</p>
					<div class="text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">Request Body</div>
					<pre class="bg-gray-100 dark:bg-gray-800 rounded p-3 text-xs overflow-x-auto leading-relaxed">{{ goalOverrideCreateShape }}</pre>
				</div>
			</div>

			<div class="border border-gray-200 dark:border-gray-700 rounded-lg overflow-hidden">
				<div class="flex items-center gap-3 px-4 py-3 bg-gray-50 dark:bg-gray-800/50">
					<span class="text-xs font-bold font-mono px-2 py-1 rounded bg-blue-100 text-blue-800 dark:bg-blue-900 dark:text-blue-200">POST</span>
					<span class="font-mono text-sm font-medium">/api/goaloverride/edit</span>
					<span class="ml-auto text-xs text-amber-600 dark:text-amber-400 font-medium">edit key required</span>
				</div>
				<div class="px-4 py-3 space-y-3">
					<p class="text-sm text-gray-600 dark:text-gray-400">Edit a goal override</p>
					<p class="text-sm text-gray-500 dark:text-gray-400">Replaces the override's values. The affected day's cached record is refreshed (both days when the date changes).</p>
					<div class="text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">Request Body</div>
					<pre class="bg-gray-100 dark:bg-gray-800 rounded p-3 text-xs overflow-x-auto leading-relaxed">{{ goalOverrideEditShape }}</pre>
				</div>
			</div>

			<div class="border border-gray-200 dark:border-gray-700 rounded-lg overflow-hidden">
				<div class="flex items-center gap-3 px-4 py-3 bg-gray-50 dark:bg-gray-800/50">
					<span class="text-xs font-bold font-mono px-2 py-1 rounded bg-blue-100 text-blue-800 dark:bg-blue-900 dark:text-blue-200">POST</span>
					<span class="font-mono text-sm font-medium">/api/goaloverride/delete</span>
					<span class="ml-auto text-xs text-amber-600 dark:text-amber-400 font-medium">edit key required</span>
				</div>
				<div class="px-4 py-3 space-y-3">
					<p class="text-sm text-gray-600 dark:text-gray-400">Delete a goal override</p>
					<div class="text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">Request Body</div>
					<pre class="bg-gray-100 dark:bg-gray-800 rounded p-3 text-xs overflow-x-auto leading-relaxed">{{ idShape }}</pre>
				</div>
			</div>
		</section>

		<!-- Query -->
		<section id="query" class="space-y-4 scroll-mt-6">
			<div class="text-2xl font-semibold border-b pb-2">Query</div>
			<p class="text-sm text-gray-500 dark:text-gray-400">Search completed entries with combined filters.</p>

			<div class="border border-gray-200 dark:border-gray-700 rounded-lg overflow-hidden">
				<div class="flex items-center gap-3 px-4 py-3 bg-gray-50 dark:bg-gray-800/50">
					<span class="text-xs font-bold font-mono px-2 py-1 rounded bg-green-100 text-green-800 dark:bg-green-900 dark:text-green-200">GET</span>
					<span class="font-mono text-sm font-medium">/api/query/custom</span>
				</div>
				<div class="px-4 py-3 space-y-3">
					<p class="text-sm text-gray-600 dark:text-gray-400">Search entries by date range, duration, bucket, description, and tags</p>
					<p class="text-sm text-gray-500 dark:text-gray-400">Pass <code class="text-xs bg-gray-100 dark:bg-gray-800 px-1 py-0.5 rounded font-mono">bucketIds</code> and <code class="text-xs bg-gray-100 dark:bg-gray-800 px-1 py-0.5 rounded font-mono">tagIds</code> as repeated query params (e.g. <code class="text-xs bg-gray-100 dark:bg-gray-800 px-1 py-0.5 rounded font-mono">?bucketIds=1&bucketIds=2</code>).</p>
					<div class="text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">Query Parameters</div>
					<pre class="bg-gray-100 dark:bg-gray-800 rounded p-3 text-xs overflow-x-auto leading-relaxed">{{ queryCustomQuery }}</pre>
					<div class="text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">Response</div>
					<pre class="bg-gray-100 dark:bg-gray-800 rounded p-3 text-xs overflow-x-auto leading-relaxed">{{ queryResultShape }}</pre>
				</div>
			</div>
		</section>

		<!-- Day Records -->
		<section id="day-records" class="space-y-4 scroll-mt-6">
			<div class="text-2xl font-semibold border-b pb-2">Day Records</div>
			<p class="text-sm text-gray-500 dark:text-gray-400">Daily summaries with cached goal percentages.</p>
			<p class="text-sm text-gray-500 dark:text-gray-400">These reporting endpoints predate the PascalCase migration and intentionally return snake_case / camelCase shapes.</p>

			<div class="border border-gray-200 dark:border-gray-700 rounded-lg overflow-hidden">
				<div class="flex items-center gap-3 px-4 py-3 bg-gray-50 dark:bg-gray-800/50">
					<span class="text-xs font-bold font-mono px-2 py-1 rounded bg-green-100 text-green-800 dark:bg-green-900 dark:text-green-200">GET</span>
					<span class="font-mono text-sm font-medium">/api/record/[day]</span>
				</div>
				<div class="px-4 py-3 space-y-3">
					<p class="text-sm text-gray-600 dark:text-gray-400">Get the day record for a single day</p>
					<p class="text-sm text-gray-500 dark:text-gray-400"><code class="text-xs bg-gray-100 dark:bg-gray-800 px-1 py-0.5 rounded font-mono">[day]</code> is an ISO date (yyyy-MM-dd).</p>
					<p class="text-sm text-gray-500 dark:text-gray-400"><code class="text-xs bg-gray-100 dark:bg-gray-800 px-1 py-0.5 rounded font-mono">totalPercentage</code> is <code class="text-xs bg-gray-100 dark:bg-gray-800 px-1 py-0.5 rounded font-mono">null</code>, with an empty <code class="text-xs bg-gray-100 dark:bg-gray-800 px-1 py-0.5 rounded font-mono">goalStatuses</code>, for any day the account has nothing to report on: a future day, or one falling before its first logged entry.</p>
					<div class="text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">Response</div>
					<pre class="bg-gray-100 dark:bg-gray-800 rounded p-3 text-xs overflow-x-auto leading-relaxed">{{ dayRecordShape }}</pre>
				</div>
			</div>

			<div class="border border-gray-200 dark:border-gray-700 rounded-lg overflow-hidden">
				<div class="flex items-center gap-3 px-4 py-3 bg-gray-50 dark:bg-gray-800/50">
					<span class="text-xs font-bold font-mono px-2 py-1 rounded bg-green-100 text-green-800 dark:bg-green-900 dark:text-green-200">GET</span>
					<span class="font-mono text-sm font-medium">/api/record/days</span>
				</div>
				<div class="px-4 py-3 space-y-3">
					<p class="text-sm text-gray-600 dark:text-gray-400">Get day records for an inclusive date range</p>
					<p class="text-sm text-gray-500 dark:text-gray-400">Returns one record per day from <code class="text-xs bg-gray-100 dark:bg-gray-800 px-1 py-0.5 rounded font-mono">startDate</code> through <code class="text-xs bg-gray-100 dark:bg-gray-800 px-1 py-0.5 rounded font-mono">endDate</code>. The response carries no dates, so records are matched to days by position.</p>
					<p class="text-sm text-gray-500 dark:text-gray-400">Returns an empty list if either date parameter is missing or invalid.</p>
					<p class="text-sm text-gray-500 dark:text-gray-400">Days the account has nothing to report on — future days, and days before its first logged entry — come back with a <code class="text-xs bg-gray-100 dark:bg-gray-800 px-1 py-0.5 rounded font-mono">null</code> <code class="text-xs bg-gray-100 dark:bg-gray-800 px-1 py-0.5 rounded font-mono">totalPercentage</code>.</p>
					<div class="text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">Query Parameters</div>
					<pre class="bg-gray-100 dark:bg-gray-800 rounded p-3 text-xs overflow-x-auto leading-relaxed">{{ dateRangeQuery }}</pre>
					<div class="text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">Response</div>
					<pre class="bg-gray-100 dark:bg-gray-800 rounded p-3 text-xs overflow-x-auto leading-relaxed">{{ dayRecordShape }}[]</pre>
				</div>
			</div>
		</section>

		<!-- Composite -->
		<section id="composite" class="space-y-4 scroll-mt-6">
			<div class="text-2xl font-semibold border-b pb-2">Composite</div>
			<p class="text-sm text-gray-500 dark:text-gray-400">Combined reads that bundle several data shapes for a day.</p>
			<p class="text-sm text-gray-500 dark:text-gray-400">These reporting endpoints predate the PascalCase migration and intentionally return snake_case / camelCase shapes.</p>

			<div class="border border-gray-200 dark:border-gray-700 rounded-lg overflow-hidden">
				<div class="flex items-center gap-3 px-4 py-3 bg-gray-50 dark:bg-gray-800/50">
					<span class="text-xs font-bold font-mono px-2 py-1 rounded bg-green-100 text-green-800 dark:bg-green-900 dark:text-green-200">GET</span>
					<span class="font-mono text-sm font-medium">/api/composite/day</span>
				</div>
				<div class="px-4 py-3 space-y-3">
					<p class="text-sm text-gray-600 dark:text-gray-400">Get a day's entries, goal statuses, and overall percentage in one call</p>
					<div class="text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">Query Parameters</div>
					<pre class="bg-gray-100 dark:bg-gray-800 rounded p-3 text-xs overflow-x-auto leading-relaxed">{{ compositeDayQuery }}</pre>
					<div class="text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">Response</div>
					<pre class="bg-gray-100 dark:bg-gray-800 rounded p-3 text-xs overflow-x-auto leading-relaxed">{{ compositeDayShape }}</pre>
				</div>
			</div>

			<div class="border border-gray-200 dark:border-gray-700 rounded-lg overflow-hidden">
				<div class="flex items-center gap-3 px-4 py-3 bg-gray-50 dark:bg-gray-800/50">
					<span class="text-xs font-bold font-mono px-2 py-1 rounded bg-green-100 text-green-800 dark:bg-green-900 dark:text-green-200">GET</span>
					<span class="font-mono text-sm font-medium">/api/composite/percentage</span>
				</div>
				<div class="px-4 py-3 space-y-3">
					<p class="text-sm text-gray-600 dark:text-gray-400">Get today's overall goal-completion percentage</p>
					<div class="text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">Response</div>
					<pre class="bg-gray-100 dark:bg-gray-800 rounded p-3 text-xs overflow-x-auto leading-relaxed">{{ compositePercentageShape }}</pre>
				</div>
			</div>

				<div class="border border-gray-200 dark:border-gray-700 rounded-lg overflow-hidden">
					<div class="flex items-center gap-3 px-4 py-3 bg-gray-50 dark:bg-gray-800/50">
						<span class="text-xs font-bold font-mono px-2 py-1 rounded bg-green-100 text-green-800 dark:bg-green-900 dark:text-green-200">GET</span>
						<span class="font-mono text-sm font-medium">/api/composite/goals</span>
					</div>
					<div class="px-4 py-3 space-y-3">
						<p class="text-sm text-gray-600 dark:text-gray-400">Get today's per-goal statuses (in the user's timezone)</p>
						<div class="text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">Response</div>
						<pre class="bg-gray-100 dark:bg-gray-800 rounded p-3 text-xs overflow-x-auto leading-relaxed">{{ compositeGoalsShape }}</pre>
					</div>
				</div>

				<div class="border border-gray-200 dark:border-gray-700 rounded-lg overflow-hidden">
					<div class="flex items-center gap-3 px-4 py-3 bg-gray-50 dark:bg-gray-800/50">
						<span class="text-xs font-bold font-mono px-2 py-1 rounded bg-green-100 text-green-800 dark:bg-green-900 dark:text-green-200">GET</span>
						<span class="font-mono text-sm font-medium">/api/composite/goalcompletionseries</span>
					</div>
					<div class="px-4 py-3 space-y-3">
						<p class="text-sm text-gray-600 dark:text-gray-400">Get today's overall goal-completion percentage sampled minute-by-minute from the start of the day to now (in the user's timezone)</p>
						<div class="text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">Response</div>
						<pre class="bg-gray-100 dark:bg-gray-800 rounded p-3 text-xs overflow-x-auto leading-relaxed">{{ compositeGoalCompletionSeriesShape }}</pre>
					</div>
				</div>
		</section>

		<!-- Watch -->
		<section id="watch" class="space-y-4 scroll-mt-6">
			<div class="text-2xl font-semibold border-b pb-2">Watch</div>
			<p class="text-sm text-gray-500 dark:text-gray-400">Compact reads suited to watch / glanceable surfaces.</p>

			<div class="border border-gray-200 dark:border-gray-700 rounded-lg overflow-hidden">
				<div class="flex items-center gap-3 px-4 py-3 bg-gray-50 dark:bg-gray-800/50">
					<span class="text-xs font-bold font-mono px-2 py-1 rounded bg-green-100 text-green-800 dark:bg-green-900 dark:text-green-200">GET</span>
					<span class="font-mono text-sm font-medium">/api/watch/percentages</span>
				</div>
				<div class="px-4 py-3 space-y-3">
					<p class="text-sm text-gray-600 dark:text-gray-400">Get goal completion percentages for the last 7 days</p>
					<div class="text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">Response</div>
					<pre class="bg-gray-100 dark:bg-gray-800 rounded p-3 text-xs overflow-x-auto leading-relaxed">{{ percentagesShape }}[]</pre>
				</div>
			</div>
		</section>

		<!-- Billing -->
		<section id="billing" class="space-y-4 scroll-mt-6">
			<div class="text-2xl font-semibold border-b pb-2">Billing</div>
			<p class="text-sm text-gray-500 dark:text-gray-400">The hosted plan's subscription state. On an instance without billing configured, every account reads as never subscribed and the webhook answers 404.</p>

			<div class="border border-gray-200 dark:border-gray-700 rounded-lg overflow-hidden">
				<div class="flex items-center gap-3 px-4 py-3 bg-gray-50 dark:bg-gray-800/50">
					<span class="text-xs font-bold font-mono px-2 py-1 rounded bg-green-100 text-green-800 dark:bg-green-900 dark:text-green-200">GET</span>
					<span class="font-mono text-sm font-medium">/api/billing/subscription</span>
				</div>
				<div class="px-4 py-3 space-y-3">
					<p class="text-sm text-gray-600 dark:text-gray-400">Get the account's hosted-plan subscription</p>
					<div class="text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">Response</div>
					<pre class="bg-gray-100 dark:bg-gray-800 rounded p-3 text-xs overflow-x-auto leading-relaxed">{{ subscriptionShape }}</pre>
				</div>
			</div>

			<div class="border border-gray-200 dark:border-gray-700 rounded-lg overflow-hidden">
				<div class="flex items-center gap-3 px-4 py-3 bg-gray-50 dark:bg-gray-800/50">
					<span class="text-xs font-bold font-mono px-2 py-1 rounded bg-blue-100 text-blue-800 dark:bg-blue-900 dark:text-blue-200">POST</span>
					<span class="font-mono text-sm font-medium">/api/billing/webhook</span>
					<span class="ml-auto text-xs text-gray-500 dark:text-gray-400 font-medium">signed, provider only</span>
				</div>
				<div class="px-4 py-3 space-y-3">
					<p class="text-sm text-gray-600 dark:text-gray-400">Where Paddle posts subscription events. Not for clients: the Paddle-Signature header is the authorization, and the body must be the raw event.</p>
					<div class="text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">Response</div>
					<pre class="bg-gray-100 dark:bg-gray-800 rounded p-3 text-xs overflow-x-auto leading-relaxed">{{ actionResultShape }}</pre>
					<p class="text-sm text-gray-500 dark:text-gray-400">200 with <code class="text-xs bg-gray-100 dark:bg-gray-800 px-1 py-0.5 rounded font-mono">Success: false</code> for an event that changes nothing (a duplicate, an out-of-order delivery, or a subscription no account has claimed); 401 for a bad signature; 400 for a malformed body; 404 when the instance has no <code class="text-xs bg-gray-100 dark:bg-gray-800 px-1 py-0.5 rounded font-mono">PADDLE_WEBHOOK_SECRET</code>.</p>
				</div>
			</div>
		</section>
	</div>
</template>

<script setup lang="ts">
definePageMeta({
	layout: "auth"
});

const tocSections = [
	{ id: "authentication", label: "Authentication" },
	{ id: "validation", label: "Validation" },
	{ id: "buckets", label: "Buckets" },
	{ id: "entries", label: "Entries" },
	{ id: "flow", label: "Flow" },
	{ id: "tags", label: "Tags" },
	{ id: "goals", label: "Goals" },
	{ id: "goal-overrides", label: "Goal Overrides" },
	{ id: "query", label: "Query" },
	{ id: "day-records", label: "Day Records" },
	{ id: "composite", label: "Composite" },
	{ id: "watch", label: "Watch" },
	{ id: "billing", label: "Billing" }
];

function scrollToSection(id: string) {
	document.getElementById(id)?.scrollIntoView({ behavior: "smooth" });
	history.replaceState(history.state, "", `#${id}`);
}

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

const subscriptionShape = `{
  Status: "trialing" | "active" | "past_due" | "paused" | "canceled" | null  // null = never subscribed
  PaidThrough: number | null  // Epoch ms the account is paid through; kept after cancellation
  CancelsAt: number | null  // Epoch ms a scheduled cancellation takes effect; the status stays active until then
  ResumesAt: number | null  // Epoch ms a paused subscription is scheduled to resume
}`;

const bucketShape = `{
  Id: number
  Name: string
  Code: string
  Color: string
  UserId: number
  Deleted: boolean
}`;

const bucketTotalShape = `{
  TimeBucketId: number
  Name: string | null
  Code: string | null
  Color: string | null
  TotalDuration: number     // Seconds logged in range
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

const bucketCreateShape = `{
  name: string            // 1-255 characters
  code: string            // 3-4 letters or digits
  color: string           // Hex: #rgb or #rrggbb
}`;

const bucketEditShape = `{
  id: number
  name: string            // 1-255 characters
  code: string            // 3-4 letters or digits
  color: string           // Hex: #rgb or #rrggbb
}`;

const idShape = `{
  id: number
}`;

const bucketDeleteImpactShape = `{
  EntryCount: number
}`;

const dateRangeQuery = `{
  startDate: string         // ISO date yyyy-MM-dd
  endDate: string           // ISO date yyyy-MM-dd
}`;

const editEntryShape = `{
  Id: number
  StartTime: number         // Unix timestamp (seconds)
  EndTime: number           // Unix timestamp (seconds)
  Description: string | null
  TimeBucketId: number | null
  TagIds: number[]          // Tag IDs
}`;

const entryViewShape = `{
  Id: number
  StartTime: number         // Unix timestamp (seconds)
  EndTime: number           // Unix timestamp (seconds)
  Description: string | null
  TimeBucketId: number | null
  TimeBucketName: string | null
  TimeBucketCode: string | null
  TimeBucketColor: string | null
  Tags: {
    Id: number
    Name: string
    Code: string
    Color: string
  }[]                        // Tags attached to the entry
}`;

const entrySummaryQuery = `{
  date?: string             // ISO date yyyy-MM-dd; takes priority over startTime/endTime
  startTime?: number        // Unix timestamp (seconds)
  endTime?: number          // Unix timestamp (seconds)
  minimumDuration?: number  // Omit entries shorter than this (seconds)
}`;

const entryCreateShape = `{
  timeBucketId: number
  startTime: number          // Unix timestamp (seconds); must be before endTime
  endTime: number            // Unix timestamp (seconds)
  description?: string
  newTags?: number[]         // Tag IDs
}`;

const entryEditShape = `{
  id: number
  description?: string
  timeBucketId?: number
  startTime?: number        // Unix timestamp (seconds); the resulting start must stay before the resulting end
  endTime?: number          // Unix timestamp (seconds)
  newTags: number[]         // Tag IDs; replaces all existing tags
}`;

const entrySplitShape = `{
  id: number
  splitTimestamp: number    // Unix timestamp to split at (seconds); must fall strictly inside the entry
  firstTimeBucketId?: number   // Defaults to original bucket
  secondTimeBucketId?: number  // Defaults to original bucket
  firstDescription?: string    // Defaults to original description
  secondDescription?: string   // Defaults to original description
}`;

const heatmapShape = `{
  Buckets: {
    Id: number
    Name: string
    Color: string
  }[]                          // Legend: buckets referenced by the cells below
  Weekly: (number | null)[][]  // Weekly[dayOfWeek][hour] = winning bucket Id
                               // (dayOfWeek 0 = Sunday … 6 = Saturday, hour 0–23),
                               // or null when nothing was logged in that slot
  Combined: (number | null)[]  // Combined[hour] = winning bucket Id across all
                               // days of the week, or null
}`;

const flowCurrentShape = `{
  Id: number | null
  StartTime: number | null     // Unix timestamp (seconds)
  Duration: number | null      // Seconds elapsed since start
  Description: string | null
  TimeBucketId: number | null
  TimeBucketName: string | null
  TimeBucketCode: string | null
  TimeBucketColor: string | null
  Code: string | null
  TextVersion: string | null   // e.g. "Work: 1h 23m"
  IsRunning: boolean
  Tags: number[]               // Tag IDs
}`;

const flowNewShape = `{
  timeBucketId?: number     // Required if code is omitted
  code?: string             // Bucket code; required if timeBucketId is omitted
  description?: string      // Defaults to empty string
  startTime?: number        // Unix timestamp (seconds); defaults to now. Must not be in the future
  newTags?: number[]        // Tag IDs for the new flow
}`;

const flowReplaceShape = `{
  timeBucketId?: number     // Required if code is omitted
  code?: string             // Bucket code; required if timeBucketId is omitted
  description?: string
  startTime?: number        // Unix timestamp (seconds); must not be in the future
  newTags?: number[]        // Replaces all existing flow tags when provided
}`;

const flowSplitShape = `{
  splitTimestamp?: number   // Unix timestamp to split at (seconds); must fall after the flow start and not in the future
  splitTimeAgo?: number     // Seconds ago to split at (alternative to splitTimestamp)
  timeBucketId?: number     // New bucket for continuing flow; defaults to current
  code?: string             // Alternative to timeBucketId
  description?: string      // Description for the continuing flow
}`;

const tagShape = `{
  Id: number
  Name: string
  Code: string
  Color: string
  UserId: number
}`;

const tagCreateShape = `{
  name: string            // 1-255 characters
  code: string            // 3-4 letters or digits
  color: string           // Hex: #rgb or #rrggbb
}`;

const tagEditShape = `{
  id: number
  name?: string           // 1-255 characters; omitted keeps the stored value
  code?: string           // 3-4 letters or digits
  color?: string          // Hex: #rgb or #rrggbb
}`;

const flowAddTagShape = `{
  tagId?: number          // Required if code is omitted
  code?: string           // Tag code; required if tagId is omitted
}`;

const goalShape = `{
  Id: number
  Name: string
  Code: string
  Color: string
  UserId: number
  Favorite: boolean
  Weight: string
  Hash: string | null
}`;

const editGoalShape = `{
  Id: number
  Name: string
  Code: string
  Weight: number
  Color: string
  UserId: number
  Favorite: boolean
  Buckets: number[]          // Bucket IDs
}`;

const goalRangeShape = `{
  Id: number
  TimeGoalId: number
  Minimum: number | null     // Minimum duration in seconds
  Maximum: number | null     // Maximum duration in seconds
  TimeType: "all_days" | "monday" | "tuesday" | "wednesday"
    | "thursday" | "friday" | "saturday" | "sunday"
    | "weekdays" | "weekends"
}`;

const goalProgressShape = `{
  GoalId: number
  Name: string
  Code: string
  Color: string
  Min: number | null         // Minimum duration in seconds
  Max: number | null         // Maximum duration in seconds
  Status: string             // "complete" | "incomplete" | "over"
  Duration: number           // Total seconds logged today
  FormattedDuration: string
  OverrideId: number | null      // Set when a goal override applies today
  OverrideReason: string | null
  GoalAddedUpdated: boolean      // True when the goal was added or updated today
}`;

const goalOverrideShape = `{
  Id: number
  TimeGoalId: number
  Date: string               // ISO date yyyy-MM-dd
  Minimum: number | null     // Minimum duration in seconds
  Maximum: number | null     // Maximum duration in seconds
  Reason: string
}`;

const goalOverrideCreateShape = `{
  timeGoalId: number
  date: string               // ISO date yyyy-MM-dd
  minimum: number | null     // Seconds
  maximum: number | null     // Seconds
  reason: string
}`;

const goalOverrideEditShape = `{
  id: number
  timeGoalId: number
  date: string               // ISO date yyyy-MM-dd
  minimum: number | null     // Seconds
  maximum: number | null     // Seconds
  reason: string
}`;

const goalRangeInputShape = `{
  Minimum: number | null     // Whole seconds, 0-604800; null for no minimum
  Maximum: number | null     // Whole seconds, 0-604800; not below Minimum
  TimeType: "all_days" | "monday" | "tuesday" | "wednesday"
    | "thursday" | "friday" | "saturday" | "sunday"
    | "weekdays" | "weekends"
}`;

const goalCreateShape = `{
  name: string               // 1-255 characters
  code: string               // 3-4 letters or digits
  color: string              // Hex: #rgb or #rrggbb
  weight: number             // Greater than 0, at most 1000
  favorite: boolean
  buckets: number[]          // Bucket IDs you own
  goalRanges: GoalRange[]    // See GoalRange below
}

GoalRange ${goalRangeInputShape}`;

const goalEditShape = `{
  id: number
  name: string               // 1-255 characters
  code: string               // 3-4 letters or digits
  color: string              // Hex: #rgb or #rrggbb
  weight: number             // Greater than 0, at most 1000
  favorite: boolean
  buckets: number[]          // Bucket IDs you own
  goalRanges: GoalRange[]    // Same shape as goal/create
}`;

const queryCustomQuery = `{
  start: number             // Unix timestamp (seconds)
  end: number               // Unix timestamp (seconds)
  minDuration: number       // Seconds
  maxDuration: number       // Seconds
  bucketIds?: number[]      // Repeatable; omit for any bucket
  tagIds?: number[]         // Repeatable; omit for any tag
  matchRule?: "bucket_or_all_tags" | "bucket_or_any_tags"
    | "bucket_and_all_tags" | "bucket_and_any_tags"
                            // How bucketIds and tagIds combine; an empty list
                            // drops its side. Default "bucket_or_all_tags"
  description?: string      // Substring match
}`;

const queryResultShape = `{
  Query: EntryView[]         // Same shape as the Entries endpoints
  EntryCount: number
  TotalDuration: number      // Seconds
  FormattedDuration: string
}`;

const dayRecordShape = `{
  totalPercentage: number | null
  goalStatuses: {
    goalId: number | null
    name: string | null
    code: string | null
    color: string | null
    min: number | null       // Seconds
    max: number | null       // Seconds
    duration: number         // Seconds
    weight: string | number | null
    overrideId: number | null      // Set when a goal override applies that day
    overrideReason: string | null
    goalAddedUpdated: boolean       // True on the day the goal was added or updated
  }[]
}`;

const compositeDayQuery = `{
  date: string              // ISO date yyyy-MM-dd
}`;

const compositeDayShape = `{
  entries: {
    id: number
    start_time: number       // Unix timestamp (seconds)
    end_time: number         // Unix timestamp (seconds)
    description: string | null
    time_bucket_id: number | null
    time_bucket_name: string | null
    time_bucket_code: string | null
    time_bucket_color: string | null
    formatted_duration: string | null
    tag_ids?: number[]
  }[]
  goalStatuses: {
    goalId: number
    name: string
    code: string
    color: string
    min: number | null       // Seconds
    max: number | null       // Seconds
    status: string
    complete: boolean
    duration: number         // Seconds
    formattedDuration: string
    overrideId: number | null      // Set when a goal override applies that day
    overrideReason: string | null
    goalAddedUpdated: boolean       // True on the day the goal was added or updated
  }[]
  dayPercentage: number
}`;

const compositePercentageShape = `{
  percentage: number
}`;

const compositeGoalCompletionSeriesShape = `{
  Time: string             // "HH:mm" in the user's timezone
  Completion: number       // Overall goal-completion %
}[]`;

const compositeGoalsShape = `{
  goalId: number
  name: string
  code: string
  color: string
  min: number | null       // Seconds
  max: number | null       // Seconds
  status: string
  complete: boolean
  duration: number         // Seconds
  formattedDuration: string
  overrideId: number | null      // Set when a goal override applies today
  overrideReason: string | null
  goalAddedUpdated: boolean       // True on the day the goal was added or updated
}[]`;

const percentagesShape = `{
  date: string               // e.g. "03/25"
  day: string                // e.g. "Tue"
  percentage: string         // e.g. "84%"
}`;
</script>
