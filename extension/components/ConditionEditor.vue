<!--
	eslint-disable vue/no-mutating-props --
	The trigger editor's components each edit their own node of one reactive
	draft that TriggerEditor owns, in place; nothing is saved until it saves.
-->
<template>
	<div class="flex flex-col gap-2" :class="{ 'card bg-neutral-50 dark:bg-neutral-800/40': depth > 1 }">
		<template v-if="condition.type === 'group'">
			<div class="flex flex-wrap items-end gap-2">
				<div>
					<label class="label" :for="`${id}-match`">{{ depth === 1 ? "Run only if" : "Group" }}</label>
					<select :id="`${id}-match`" v-model="condition.match" class="field w-auto">
						<option value="all">all of these hold</option>
						<option value="any">any of these holds</option>
						<option value="none">none of these holds</option>
					</select>
				</div>
				<button v-if="removable" type="button" class="btn-icon ms-auto" aria-label="Remove this group" @click="emit('remove')">
					<Trash2 class="size-4" aria-hidden="true" />
				</button>
			</div>
			<p v-if="depth === 1 && condition.conditions.length === 0" class="muted text-sm">No conditions: the trigger runs every time.</p>
			<ConditionEditor
				v-for="(child, index) in condition.conditions"
				:key="index"
				:condition="child"
				:catalog="catalog"
				:depth="depth + 1"
				:signed-in="signedIn"
				removable
				@remove="condition.conditions.splice(index, 1)"
			/>
			<div class="flex items-end gap-2">
				<div>
					<label class="label" :for="`${id}-add`">Add a condition</label>
					<select :id="`${id}-add`" v-model="adding" class="field w-auto">
						<option v-for="choice in choices" :key="choice.type" :value="choice.type">{{ choice.label }}</option>
					</select>
				</div>
				<button type="button" class="btn-outline" @click="add"><Plus class="size-4" aria-hidden="true" />Add</button>
			</div>
		</template>

		<template v-else>
			<div class="flex items-start gap-2">
				<p class="flex-1 text-sm font-medium">{{ title }}</p>
				<button v-if="removable" type="button" class="btn-icon" :aria-label="`Remove condition: ${title}`" @click="emit('remove')">
					<Trash2 class="size-4" aria-hidden="true" />
				</button>
			</div>

			<div v-if="condition.type === 'timeOfDay'" class="flex flex-wrap gap-2">
				<div>
					<label class="label" :for="`${id}-from`">From</label>
					<input :id="`${id}-from`" v-model="condition.from" type="time" class="field w-auto" required >
				</div>
				<div>
					<label class="label" :for="`${id}-to`">Until</label>
					<input :id="`${id}-to`" v-model="condition.to" type="time" class="field w-auto" required >
				</div>
				<p class="muted basis-full text-xs">By this device's clock. An end before the start runs past midnight.</p>
			</div>

			<fieldset v-else-if="condition.type === 'weekday'" class="flex flex-wrap gap-3">
				<legend class="sr-only">Days</legend>
				<label v-for="day in WEEKDAYS" :key="day" class="flex cursor-pointer items-center gap-1 text-sm capitalize">
					<input v-model="condition.days" type="checkbox" :value="day" >{{ day.slice(0, 3) }}
				</label>
			</fieldset>

			<div v-else-if="condition.type === 'timerRunning'">
				<label class="label" :for="`${id}-running`">Timer</label>
				<select :id="`${id}-running`" v-model="condition.running" class="field w-auto">
					<option :value="true">is running</option>
					<option :value="false">is not running</option>
				</select>
			</div>

			<IdChecklist v-else-if="condition.type === 'timerBucket'" v-model="condition.bucketIds" :items="catalog.buckets" legend="Running in any of" empty="Sign in to choose buckets." />

			<IdSelect v-else-if="condition.type === 'timerTag'" v-model="condition.tagId" :items="catalog.tags" label="Running with the tag" />

			<div v-else-if="condition.type === 'timerDuration'" class="flex flex-wrap items-end gap-2">
				<CompareSelect v-model="condition.compare" :label="'Has run'" />
				<NumberField v-model="condition.minutes" label="Minutes" :max="10080" />
			</div>

			<div v-else-if="condition.type === 'goalStatus'" class="flex flex-wrap items-end gap-2">
				<div>
					<label class="label" :for="`${id}-scope`">Which goals</label>
					<select :id="`${id}-scope`" v-model="condition.scope" class="field w-auto" @change="onScope">
						<option value="any">Any goal today</option>
						<option value="every">Every goal today</option>
						<option value="goal">One goal</option>
					</select>
				</div>
				<IdSelect v-if="condition.scope === 'goal'" :model-value="condition.goalId ?? 0" :items="catalog.goals" label="Goal" @update:model-value="condition.goalId = $event" />
				<div>
					<label class="label" :for="`${id}-status`">Is</label>
					<select :id="`${id}-status`" v-model="condition.status" class="field w-auto">
						<option value="incomplete">not complete yet</option>
						<option value="complete">complete</option>
						<option value="over">over its maximum</option>
					</select>
				</div>
			</div>

			<div v-else-if="condition.type === 'goalProgress'" class="flex flex-wrap items-end gap-2">
				<IdSelect v-model="condition.goalId" :items="catalog.goals" label="Goal" />
				<CompareSelect v-model="condition.compare" label="Progress is" />
				<NumberField v-model="condition.percent" label="Percent" :max="1000" />
			</div>

			<div v-else-if="condition.type === 'dayCompletion'" class="flex flex-wrap items-end gap-2">
				<CompareSelect v-model="condition.compare" label="Today's completion is" />
				<NumberField v-model="condition.percent" label="Percent" :max="100" />
			</div>

			<div v-else-if="condition.type === 'bucketTime'" class="flex flex-wrap items-end gap-2">
				<IdSelect v-model="condition.bucketId" :items="catalog.buckets" label="Bucket" />
				<CompareSelect v-model="condition.compare" label="Has today" />
				<NumberField v-model="condition.minutes" label="Minutes" :max="1440" />
			</div>

			<p v-if="needsAccount && !signedIn" class="muted text-xs">Needs a signed-in account; without one this condition never holds.</p>
		</template>
	</div>
</template>

<script setup lang="ts">
/* eslint-disable vue/no-mutating-props -- see the note above the template */
import { computed, ref, useId } from "vue";
import { Plus, Trash2 } from "@lucide/vue";
import IdChecklist from "./IdChecklist.vue";
import IdSelect from "./IdSelect.vue";
import CompareSelect from "./CompareSelect.vue";
import NumberField from "./NumberField.vue";
import { MAX_CONDITION_DEPTH, WEEKDAYS, type TriggerCondition, type TriggerConditionType } from "../../shared/triggers/definition";
import { CONDITION_CHOICES, newCondition, type Catalog } from "../lib/editor";

defineOptions({ name: "ConditionEditor" });

const props = defineProps<{ condition: TriggerCondition; catalog: Catalog; depth: number; removable?: boolean; signedIn: boolean }>();
const emit = defineEmits<{ remove: [] }>();

const id = useId();
const choices = computed(() => CONDITION_CHOICES.filter((choice) => choice.type !== "group" || props.depth < MAX_CONDITION_DEPTH));
const adding = ref<TriggerConditionType>("timeOfDay");
const title = computed(() => CONDITION_CHOICES.find((choice) => choice.type === props.condition.type)?.label ?? props.condition.type);
const needsAccount = computed(() => CONDITION_CHOICES.find((choice) => choice.type === props.condition.type)?.needsAccount ?? false);

function add() {
	if (props.condition.type !== "group") return;
	props.condition.conditions.push(newCondition(adding.value, props.catalog));
}

function onScope() {
	if (props.condition.type !== "goalStatus") return;
	props.condition.goalId = props.condition.scope === "goal" ? props.catalog.goals[0]?.Id ?? null : null;
}
</script>
