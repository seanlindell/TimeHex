<template>
	<div>		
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
