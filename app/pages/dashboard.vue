<template>
	<div>		
		<ClientOnly>
			<div
				class="flex items-center justify-center gap-2 cursor-pointer select-none"
				@click="toggleEntriesPanel"
			>
				<h2 class="text-2xl font-bold text-center">Time Activity Today</h2>
				<UIcon
					name="i-heroicons:chevron-down"
					size="35"
					:class="[
						'transition-transform duration-300',
						entriesPanelOpen ? 'rotate-180' : 'rotate-0'
					]"
				/>
			</div>
			<UCollapsible :open="entriesPanelOpen" :unmount-on-hide="false">
				<template #content>
					<EntryList />
				</template>
			</UCollapsible>
		</ClientOnly>
	</div>
</template>

<script setup>
import EntryList from "~/components/EntryList.vue";

const { loggedIn } = useUserSession();

const entriesPanelOpen = ref(true);
function toggleEntriesPanel() {
	entriesPanelOpen.value = !entriesPanelOpen.value;
}

if (!loggedIn.value) {
	navigateTo("/login");
}

</script>

<style lang="scss" scoped></style>
