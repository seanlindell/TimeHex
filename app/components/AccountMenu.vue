<template>
	<UPopover v-model:open="open" :content="{ side: 'right', align: 'end', sideOffset: 10 }">
		<UTooltip text="Account" :content="{ side: 'right' }" :delay-duration="200">
			<button
				type="button"
				class="flex size-11 items-center justify-center rounded-full bg-accented text-default font-semibold cursor-pointer hover:bg-primary/15 hover:text-primary transition-colors motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
				aria-label="Account menu"
				:aria-expanded="open"
			>
				{{ initial }}
			</button>
		</UTooltip>

		<template #content>
			<div class="flex flex-col gap-1 p-2 min-w-56">
				<div class="px-3 py-2">
					<div class="text-sm font-semibold text-default truncate">{{ user?.username }}</div>
					<div class="text-xs text-muted truncate">{{ user?.email }}</div>
				</div>
				<NuxtLink to="/settings" class="flex items-center gap-3 rounded-full px-3 py-2 text-sm font-medium text-default hover:bg-accented focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary" @click="open = false">
					<UIcon name="i-lucide-settings" class="size-5 text-muted" aria-hidden="true" />
					Settings
				</NuxtLink>
				<button type="button" class="flex items-center gap-3 rounded-full px-3 py-2 text-sm font-medium text-default hover:bg-accented cursor-pointer text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary" @click="logout">
					<UIcon name="i-lucide-log-out" class="size-5 text-muted" aria-hidden="true" />
					Log out
				</button>
			</div>
		</template>
	</UPopover>
</template>

<script setup lang="ts">
const { user, clear } = useUserSession();

const open = ref(false);

const initial = computed(() => (user.value?.username?.trim().charAt(0) || "?").toUpperCase());

async function logout() {
	open.value = false;
	await clear();
	navigateTo("/login");
}
</script>
