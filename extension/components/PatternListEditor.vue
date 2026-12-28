<!--
	eslint-disable vue/no-mutating-props --
	The trigger editor's components each edit their own node of one reactive
	draft that TriggerEditor owns, in place; nothing is saved until it saves.
-->
<template>
	<fieldset class="flex flex-col gap-2">
		<legend class="label">{{ legend }}</legend>
		<p v-if="hint" class="muted -mt-1 text-xs">{{ hint }}</p>
		<div v-for="(pattern, index) in patterns" :key="index" class="flex gap-2">
			<label class="sr-only" :for="`${id}-kind-${index}`">How to match pattern {{ index + 1 }}</label>
			<select :id="`${id}-kind-${index}`" v-model="pattern.kind" class="field w-36 shrink-0">
				<option v-for="kind in KINDS" :key="kind.value" :value="kind.value">{{ kind.label }}</option>
			</select>
			<label class="sr-only" :for="`${id}-value-${index}`">Pattern {{ index + 1 }}</label>
			<input :id="`${id}-value-${index}`" v-model="pattern.value" class="field font-mono" :placeholder="placeholder(pattern.kind)" autocomplete="off" spellcheck="false" >
			<button type="button" class="btn-icon" :aria-label="`Remove pattern ${index + 1}`" @click="patterns.splice(index, 1)">
				<X class="size-4" aria-hidden="true" />
			</button>
		</div>
		<button type="button" class="btn-outline self-start" @click="patterns.push({ kind: 'domain', value: '' })">
			<Plus class="size-4" aria-hidden="true" />Add a site
		</button>
	</fieldset>
</template>

<script setup lang="ts">
import { useId } from "vue";
import { Plus, X } from "@lucide/vue";
import type { UrlPattern, UrlPatternKind } from "../../shared/triggers/definition";

defineProps<{ patterns: UrlPattern[]; legend: string; hint?: string }>();

const id = useId();

const KINDS: { value: UrlPatternKind; label: string }[] = [
	{ value: "domain", label: "Site" },
	{ value: "prefix", label: "Starts with" },
	{ value: "contains", label: "Contains" },
	{ value: "wildcard", label: "Wildcard" },
	{ value: "regex", label: "Regular expression" },
];

function placeholder(kind: UrlPatternKind): string {
	switch (kind) {
		case "domain":
			return "youtube.com";
		case "prefix":
			return "https://github.com/my-org";
		case "contains":
			return "/watch?v=";
		case "wildcard":
			return "*.reddit.com/r/*";
		case "regex":
			return "^https://(www\\.)?x\\.com/";
	}
}
</script>
