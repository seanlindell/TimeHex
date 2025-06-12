<template>
	<div>
		
		<h2 class="text-2xl font-h2ld">Time Activity Today</h2>
		<EntryList />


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
