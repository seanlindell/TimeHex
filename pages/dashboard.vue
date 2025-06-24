<template>
	<div>		
		<ClientOnly>
			<EntryList />
		</ClientOnly>
	</div>
</template>

<script setup>
import EntryList from "~/components/EntryList.vue";

const { loggedIn, user, session, fetch, clear } = useUserSession();

if (!loggedIn.value) {
	navigateTo("/login");
}

</script>

<style lang="scss" scoped></style>
