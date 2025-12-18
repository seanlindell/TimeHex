<template>
	<div>		
		<ClientOnly>
			<div class="flex items-center justify-center gap-2">
				<h2 class="text-2xl font-h2ld text-center">Time Activity Today</h2>
				<UIcon 
					name="i-heroicons:chevron-down" 
					size="35"
					@click="toggleEntriesPannel"
					:class="[
						'transition-transform duration-300 cursor-pointer',
						entriesPannelOpen ? 'rotate-180' : 'rotate-0'
					]"
				/>
			</div>
			<UCollapsible :open="entriesPannelOpen" :unmount-on-hide="false">
				<template #content>
					<EntryList />
				</template>
			</UCollapsible>
		</ClientOnly>
	</div>
</template>

<script setup>
import EntryList from "~/components/EntryList.vue";

const { loggedIn, user, session, fetch, clear } = useUserSession();

const entriesPannelOpen = ref(true);
function toggleEntriesPannel() {
	entriesPannelOpen.value = !entriesPannelOpen.value;
}

if (!loggedIn.value) {
	navigateTo("/login");
}

</script>

<style lang="scss" scoped></style>
