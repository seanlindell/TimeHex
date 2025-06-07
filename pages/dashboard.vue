<template>
	<div>
		<div v-if="loggedIn">
			<h2>Time Activity Today</h2>
			<EntryList />
		</div>
	</div>
</template>

<script setup>
import EntryList from "~/components/TimeEntryList.vue";

const { loggedIn, user, session, fetch, clear } = useUserSession();

if (!loggedIn.value) {
	navigateTo("/login");
}

</script>

<style lang="scss" scoped></style>
