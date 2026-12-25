<!--
	eslint-disable vue/no-mutating-props --
	The trigger editor's components each edit their own node of one reactive
	draft that TriggerEditor owns, in place; nothing is saved until it saves.
-->
<template>
	<div class="card flex flex-col gap-2">
		<div class="flex items-start gap-2">
			<p class="flex-1 text-sm font-medium">{{ index + 1 }}. {{ title }}</p>
			<button type="button" class="btn-icon" :aria-label="`Remove action ${index + 1}: ${title}`" @click="emit('remove')">
				<Trash2 class="size-4" aria-hidden="true" />
			</button>
		</div>

		<template v-if="action.type === 'startTimer'">
			<IdSelect v-model="action.bucketId" :items="catalog.buckets" label="Bucket" />
			<div>
				<label class="label" :for="`${id}-when`">If another timer is running</label>
				<select :id="`${id}-when`" v-model="action.whenRunning" class="field w-auto">
					<option value="switch">switch to this one</option>
					<option value="keep">leave it running</option>
				</select>
			</div>
			<IdChecklist v-model="action.tagIds" :items="catalog.tags" legend="Tags (optional)" empty="No tags in this account." />
			<div>
				<label class="label" :for="`${id}-description`">Description (optional)</label>
				<input :id="`${id}-description`" v-model="action.description" class="field" maxlength="255" >
			</div>
		</template>

		<IdChecklist
			v-else-if="action.type === 'stopTimer'"
			v-model="action.bucketIds"
			:items="catalog.buckets"
			legend="Only when the timer is on (leave empty for any bucket)"
			empty="Stops whatever timer is running."
		/>

		<p v-else-if="action.type === 'restoreTimer'" class="muted text-sm">
			Ends the timer the last trigger started and goes back to the one it replaced (or stops, if none was running).
			Does nothing once you have changed the timer yourself.
		</p>

		<IdSelect v-else-if="action.type === 'addTag'" v-model="action.tagId" :items="catalog.tags" label="Tag" />

		<div v-else-if="action.type === 'redirect'">
			<label class="label" :for="`${id}-url`">Go to</label>
			<input :id="`${id}-url`" v-model="action.url" class="field font-mono" type="url" placeholder="https://timehex.net/dashboard" autocomplete="off" spellcheck="false" >
		</div>

		<div v-else-if="action.type === 'pause'" class="flex flex-col gap-1">
			<NumberField v-model="action.continueMinutes" label="“Continue anyway” for (minutes; 0 to block)" :max="240" />
			<p class="muted text-xs">Shows a page with today's goals instead of the site.</p>
		</div>

		<p v-else-if="action.type === 'closeTab'" class="muted text-sm">Closes the tab that opened the page.</p>

		<div v-else-if="action.type === 'notify'">
			<label class="label" :for="`${id}-message`">Message</label>
			<input :id="`${id}-message`" v-model="action.message" class="field" maxlength="255" >
			<p v-if="isSafari" class="muted mt-1 text-xs">Safari has no notifications: the toolbar icon shows “!” instead.</p>
		</div>

		<p v-if="needsAccount && !signedIn" class="muted text-xs">Needs a signed-in account; without one this action is skipped.</p>
	</div>
</template>

<script setup lang="ts">
import { computed, useId } from "vue";
import { Trash2 } from "@lucide/vue";
import IdChecklist from "./IdChecklist.vue";
import IdSelect from "./IdSelect.vue";
import NumberField from "./NumberField.vue";
import type { TriggerAction } from "../../shared/triggers/definition";
import { ACTION_CHOICES, type Catalog } from "../lib/editor";

const props = defineProps<{ action: TriggerAction; index: number; catalog: Catalog; signedIn: boolean }>();
const emit = defineEmits<{ remove: [] }>();

const id = useId();
const title = computed(() => ACTION_CHOICES.find((choice) => choice.type === props.action.type)?.label ?? props.action.type);
const needsAccount = computed(() => ACTION_CHOICES.find((choice) => choice.type === props.action.type)?.needsAccount ?? false);
const isSafari = import.meta.env.BROWSER === "safari";
</script>
