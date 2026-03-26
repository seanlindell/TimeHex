<template>
	<div class="max-w-4xl mx-auto p-6 space-y-10">
		<div>
			<div class="text-4xl font-bold mb-2">TimeHex API Documentation</div>
			<div class="text-sm text-gray-500 dark:text-gray-400">Last updated: 2026-03-25</div>
		</div>

		<UAlert
			title="Beta Disclaimer"
			icon="mingcute:warning-line"
			description="TimeHex is in beta. There may be downtime, bugs, and breaking changes. Input validation is minimal — please don't try to break things."
			color="warning"
			variant="subtle"
		/>

		<!-- Authentication -->
		<section class="space-y-4">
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
		</section>

		<!-- Buckets -->
		<section class="space-y-4">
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
		</section>

		<!-- Entries -->
		<section class="space-y-4">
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
					<pre class="bg-gray-100 dark:bg-gray-800 rounded p-3 text-xs overflow-x-auto leading-relaxed">{{ entryRawShape }}</pre>
				</div>
			</div>

			<div class="border border-gray-200 dark:border-gray-700 rounded-lg overflow-hidden">
				<div class="flex items-center gap-3 px-4 py-3 bg-gray-50 dark:bg-gray-800/50">
					<span class="text-xs font-bold font-mono px-2 py-1 rounded bg-green-100 text-green-800 dark:bg-green-900 dark:text-green-200">GET</span>
					<span class="font-mono text-sm font-medium">/api/entry/today</span>
				</div>
				<div class="px-4 py-3 space-y-3">
					<p class="text-sm text-gray-600 dark:text-gray-400">Get today's completed entries</p>
					<p class="text-sm text-gray-500 dark:text-gray-400">Based on your timezone setting. Does not include the running flow.</p>
					<div class="text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">Response</div>
					<pre class="bg-gray-100 dark:bg-gray-800 rounded p-3 text-xs overflow-x-auto leading-relaxed">{{ entrySummaryShape }}[]</pre>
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
						Includes the running flow if the range covers today.
					</p>
					<div class="text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">Query Parameters</div>
					<pre class="bg-gray-100 dark:bg-gray-800 rounded p-3 text-xs overflow-x-auto leading-relaxed">{{ entrySummaryQuery }}</pre>
					<div class="text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">Response</div>
					<pre class="bg-gray-100 dark:bg-gray-800 rounded p-3 text-xs overflow-x-auto leading-relaxed">{{ entrySummaryShape }}[]</pre>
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
		<section class="space-y-4">
			<div class="text-2xl font-semibold border-b pb-2">Flow</div>
			<p class="text-sm text-gray-500 dark:text-gray-400">The currently running timer session. Only one flow can be active at a time.</p>

			<div class="border border-gray-200 dark:border-gray-700 rounded-lg overflow-hidden">
				<div class="flex items-center gap-3 px-4 py-3 bg-gray-50 dark:bg-gray-800/50">
					<span class="text-xs font-bold font-mono px-2 py-1 rounded bg-green-100 text-green-800 dark:bg-green-900 dark:text-green-200">GET</span>
					<span class="font-mono text-sm font-medium">/api/flow/current</span>
				</div>
				<div class="px-4 py-3 space-y-3">
					<p class="text-sm text-gray-600 dark:text-gray-400">Get the current running flow</p>
					<p class="text-sm text-gray-500 dark:text-gray-400">Returns <code class="text-xs bg-gray-100 dark:bg-gray-800 px-1 py-0.5 rounded font-mono">is_running: false</code> with all other fields null when no flow is active.</p>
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
					<p class="text-sm text-gray-500 dark:text-gray-400">Updates the current flow in-place — the previous flow is discarded, not saved as an entry. When <code class="text-xs bg-gray-100 dark:bg-gray-800 px-1 py-0.5 rounded font-mono">newTags</code> is provided, all existing flow tags are replaced.</p>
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
				</div>
			</div>
		</section>

		<!-- Tags -->
		<section class="space-y-4">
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
		<section class="space-y-4">
			<div class="text-2xl font-semibold border-b pb-2">Goals</div>
			<p class="text-sm text-gray-500 dark:text-gray-400">Time targets associated with one or more buckets.</p>

			<div class="border border-gray-200 dark:border-gray-700 rounded-lg overflow-hidden">
				<div class="flex items-center gap-3 px-4 py-3 bg-gray-50 dark:bg-gray-800/50">
					<span class="text-xs font-bold font-mono px-2 py-1 rounded bg-green-100 text-green-800 dark:bg-green-900 dark:text-green-200">GET</span>
					<span class="font-mono text-sm font-medium">/api/goal/progress</span>
				</div>
				<div class="px-4 py-3 space-y-3">
					<p class="text-sm text-gray-600 dark:text-gray-400">Get today's goal progress</p>
					<p class="text-sm text-gray-500 dark:text-gray-400">Returns all active goals with today's accumulated duration and status. Includes the running flow in totals.</p>
					<div class="text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">Response</div>
					<pre class="bg-gray-100 dark:bg-gray-800 rounded p-3 text-xs overflow-x-auto leading-relaxed">{{ goalProgressShape }}[]</pre>
				</div>
			</div>
		</section>

		<!-- Utilities -->
		<section class="space-y-4">
			<div class="text-2xl font-semibold border-b pb-2">Utilities</div>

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
	</div>
</template>

<script setup lang="ts">
definePageMeta({
	layout: "auth"
});

const bucketShape = `{
  id: number
  name: string
  code: string
  color: string
  user_id: number
  deleted: boolean
}`;

const bucketCreateShape = `{
  name: string
  code: string
  color: string
}`;

const bucketEditShape = `{
  id: number
  name: string
  code: string
  color: string
}`;

const idShape = `{
  id: number
}`;

const entryRawShape = `{
  id: number
  start_time: number        // Unix timestamp (seconds)
  end_time: number          // Unix timestamp (seconds)
  description: string | null
  time_bucket_id: number
  user_id: number
}`;

const entrySummaryShape = `{
  id: number
  start_time: number        // Unix timestamp (seconds)
  end_time: number          // Unix timestamp (seconds)
  description: string | null
  time_bucket_id: number | null
  time_bucket_name: string | null
  time_bucket_code: string | null
  time_bucket_color: string | null
  code: string | null
  formatted_duration: string
}`;

const entrySummaryQuery = `{
  date?: string             // ISO date yyyy-MM-dd; takes priority over startTime/endTime
  startTime?: number        // Unix timestamp (seconds)
  endTime?: number          // Unix timestamp (seconds)
  minimumDuration?: number  // Omit entries shorter than this (seconds)
}`;

const entryEditShape = `{
  id: number
  description?: string
  timeBucketId?: number
  startTime?: number        // Unix timestamp (seconds)
  endTime?: number          // Unix timestamp (seconds)
  newTags: number[]         // Tag IDs; replaces all existing tags
}`;

const entrySplitShape = `{
  id: number
  splitTimestamp: number    // Unix timestamp to split at (seconds)
  firstTimeBucketId?: number   // Defaults to original bucket
  secondTimeBucketId?: number  // Defaults to original bucket
  firstDescription?: string    // Defaults to original description
  secondDescription?: string   // Defaults to original description
}`;

const flowCurrentShape = `{
  id: number | null
  start_time: number | null    // Unix timestamp (seconds)
  duration: number | null      // Seconds elapsed since start
  description: string | null
  time_bucket_id: number | null
  time_bucket_name: string | null
  time_bucket_code: string | null
  time_bucket_color: string | null
  code: string | null
  text_version: string | null  // e.g. "Work: 1h 23m"
  is_running: boolean
  tags: number[]               // Tag IDs
}`;

const flowNewShape = `{
  timeBucketId?: number     // Required if code is omitted
  code?: string             // Bucket code; required if timeBucketId is omitted
  description?: string      // Defaults to empty string
  startTime?: number        // Unix timestamp (seconds); defaults to now
  newTags?: number[]        // Tag IDs for the new flow
}`;

const flowReplaceShape = `{
  timeBucketId?: number     // Required if code is omitted
  code?: string             // Bucket code; required if timeBucketId is omitted
  description?: string
  startTime?: number        // Unix timestamp (seconds)
  newTags?: number[]        // Replaces all existing flow tags when provided
}`;

const flowSplitShape = `{
  splitTimestamp?: number   // Unix timestamp to split at (seconds)
  splitTimeAgo?: number     // Seconds ago to split at (alternative to splitTimestamp)
  timeBucketId?: number     // New bucket for continuing flow; defaults to current
  code?: string             // Alternative to timeBucketId
  description?: string      // Description for the continuing flow
}`;

const tagShape = `{
  id: number
  name: string
  color: string
  user_id: number
}`;

const tagCreateShape = `{
  name: string
  color: string
}`;

const tagEditShape = `{
  id: number
  name?: string
  color?: string
}`;

const goalProgressShape = `{
  name: string
  code: string
  color: string
  min: number | null         // Minimum duration in seconds
  max: number | null         // Maximum duration in seconds
  status: "complete" | "incomplete" | "over"
  duration: number           // Total seconds logged today
  formattedDuration: string
}`;

const percentagesShape = `{
  date: string               // e.g. "03/25"
  day: string                // e.g. "Tue"
  percentage: string         // e.g. "84%"
}`;
</script>
