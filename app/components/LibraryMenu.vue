<template>
	<nav aria-label="Library" class="flex flex-col gap-1 p-2 min-w-52">
		<NuxtLink
			v-for="item in libraryItems"
			:key="item.to"
			:to="item.to"
			class="flex items-center gap-3 rounded-full px-3 py-2 text-sm font-medium text-default hover:bg-accented focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
			@click="emit('navigate')"
		>
			<UIcon :name="item.icon" class="size-5 text-muted" aria-hidden="true" />
			{{ item.label }}
		</NuxtLink>
	</nav>
</template>

<script setup lang="ts">
// The Library popover's contents: the catalog pages and the entry query.
const emit = defineEmits<{ navigate: [] }>();

const { libraryItems } = useShellNavigation();
</script>
