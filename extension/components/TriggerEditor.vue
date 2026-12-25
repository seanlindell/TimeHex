<template>
	<form class="flex flex-col gap-5" novalidate @submit.prevent="save">
		<h2 class="text-lg font-semibold">{{ original ? `Edit “${original.name}”` : "New trigger" }}</h2>

		<div class="grid gap-3 sm:grid-cols-2">
			<div>
				<label class="label" :for="`${id}-name`">Name</label>
				<input :id="`${id}-name`" v-model="name" class="field" maxlength="255" required >
			</div>
			<div>
				<label class="label" :for="`${id}-scope`">Keep it</label>
				<select :id="`${id}-scope`" v-model="scope" class="field">
					<option value="synced" :disabled="!signedIn">In my account (every signed-in browser)</option>
					<option value="local">In this browser only</option>
				</select>
			</div>
			<label class="flex cursor-pointer items-center gap-2 text-sm">
				<input v-model="enabled" type="checkbox" >On
			</label>
		</div>

		<section class="flex flex-col gap-3" aria-labelledby="when-heading">
			<h3 id="when-heading" class="font-semibold">When</h3>
			<div>
				<label class="label" :for="`${id}-event`">Event</label>
				<select :id="`${id}-event`" v-model="definition.event" class="field w-auto">
					<option value="open">A tab opens one of these sites</option>
					<option value="focus">You switch to one of these sites</option>
					<option value="leave">You leave one of these sites</option>
					<option value="close">The last tab on these sites closes</option>
				</select>
			</div>
			<PatternListEditor :patterns="definition.match.include" legend="Sites" hint="“Site” matches the domain and its subdomains: youtube.com covers m.youtube.com." />
			<details class="text-sm">
				<summary class="cursor-pointer">Pages to skip ({{ definition.match.exclude.length }})</summary>
				<div class="mt-2">
					<PatternListEditor :patterns="definition.match.exclude" legend="Never on" />
				</div>
			</details>
		</section>

		<section class="flex flex-col gap-3" aria-labelledby="if-heading">
			<h3 id="if-heading" class="font-semibold">If</h3>
			<ConditionEditor :condition="definition.conditions" :catalog="catalog" :depth="1" :signed-in="signedIn" />
		</section>

		<section class="flex flex-col gap-3" aria-labelledby="then-heading">
			<h3 id="then-heading" class="font-semibold">Then</h3>
			<ActionEditor
				v-for="(action, index) in definition.actions"
				:key="index"
				:action="action"
				:index="index"
				:catalog="catalog"
				:signed-in="signedIn"
				@remove="definition.actions.splice(index, 1)"
			/>
			<div class="flex items-end gap-2">
				<div>
					<label class="label" :for="`${id}-add-action`">Add an action</label>
					<select :id="`${id}-add-action`" v-model="addingAction" class="field w-auto">
						<option v-for="choice in ACTION_CHOICES" :key="choice.type" :value="choice.type" :disabled="choice.tab && !tabEvent">
							{{ choice.label }}{{ choice.tab && !tabEvent ? " (only when a page opens or is switched to)" : "" }}
						</option>
					</select>
				</div>
				<button type="button" class="btn-outline" @click="addAction"><Plus class="size-4" aria-hidden="true" />Add</button>
			</div>
			<NumberField v-model="definition.cooldownMinutes" label="Then stay quiet for (minutes)" :max="1440" />
		</section>

		<div v-if="error" role="alert" class="alert-error">{{ error }}</div>

		<div class="flex gap-2">
			<button type="submit" class="btn-primary" :disabled="saving">{{ saving ? "Saving…" : "Save" }}</button>
			<button type="button" class="btn-outline" @click="emit('close')">Cancel</button>
		</div>
	</form>
</template>

<script setup lang="ts">
import { computed, reactive, ref, useId } from "vue";
import { Plus } from "@lucide/vue";
import ActionEditor from "./ActionEditor.vue";
import ConditionEditor from "./ConditionEditor.vue";
import NumberField from "./NumberField.vue";
import PatternListEditor from "./PatternListEditor.vue";
import { TAB_EVENTS, type TriggerActionType, type TriggerDefinition } from "../../shared/triggers/definition";
import { ACTION_CHOICES, cloneDefinition, newAction, type Catalog } from "../lib/editor";
import { saveTrigger, TriggerSaveError, type TriggerItem, type TriggerScope } from "../lib/triggers";

const props = defineProps<{
	original: TriggerItem | null;
	start: { name: string; definition: TriggerDefinition; scope: TriggerScope };
	catalog: Catalog;
	signedIn: boolean;
}>();
const emit = defineEmits<{ close: []; saved: [id: string] }>();

const id = useId();
const name = ref(props.start.name);
const scope = ref<TriggerScope>(props.signedIn ? props.start.scope : "local");
const enabled = ref(props.original?.enabled ?? true);
const definition = reactive(cloneDefinition(props.start.definition));
const addingAction = ref<TriggerActionType>("startTimer");
const error = ref<string | null>(null);
const saving = ref(false);

const tabEvent = computed(() => TAB_EVENTS.includes(definition.event));

function addAction() {
	definition.actions.push(newAction(addingAction.value, props.catalog));
}

async function save() {
	error.value = null;
	saving.value = true;
	try {
		const saved = await saveTrigger({ name: name.value, enabled: enabled.value, scope: scope.value, definition }, props.original);
		emit("saved", saved);
	} catch (caught) {
		error.value = caught instanceof TriggerSaveError ? caught.message : "The trigger couldn't be saved.";
	} finally {
		saving.value = false;
	}
}
</script>
