<template>
	<div>
		<UButton class="cursor-pointer" @click.prevent="clear" v-if="loggedIn"
			>Logout</UButton
		>
		<UButton class="cursor-pointer" v-else to="/login">Login</UButton>

		<div v-if="loggedIn">
			<!-- TODO: Change to use user's timezone -->
			Hello <ULink to="/settings">{{ user.username }}</ULink
			>! - <UButton :to="daySummaryLink">Day Summary</UButton>

			<hr />

			<h2>Current Timer</h2>
			<CurrentFlow />

			<hr />

			<h2>Time Activity Today</h2>
			<EntryList />

			<hr />

			<h2>Your Buckets</h2>
			<UButton :to="{ name: 'bucket-id', params: { id: null } }">
				New Bucket
			</UButton>
			<BucketsList />

			<hr />

			<h2>Your Goals</h2>
			<UButton :to="{ name: 'goal-id', params: { id: null } }">
				New Goal
			</UButton>
			<GoalsList />
		</div>
	</div>
</template>

<script setup>
import BucketsList from "~/components/BucketsList.vue";
import EntryList from "~/components/TimeEntryList.vue";
import CurrentFlow from "~/components/CurrentFlow.vue";
import { DateTime } from "luxon";

const { loggedIn, user, session, fetch, clear } = useUserSession();

const date = DateTime.now();
const currentDate = ref(date.toFormat("yyyy-MM-dd"));
const daySummaryLink = ref(`/day/${currentDate.value}`);
</script>

<style lang="scss" scoped></style>
