<template>
	<div class="flex flex-col gap-1 p-2 min-w-56">
		<nav aria-label="Library" class="flex flex-col gap-1">
			<NuxtLink
				v-for="item in libraryItems"
				:key="item.to"
				:to="item.to"
				class="menu-row"
				@click="emit('navigate')"
			>
				<UIcon :name="item.icon" class="size-5 text-muted" aria-hidden="true" />
				{{ item.label }}
			</NuxtLink>
		</nav>

		<!-- A phone has no rail, so the account's corner of it lives here too. -->
		<template v-if="account">
			<div class="my-1 border-t border-default" role="separator" />
			<div class="px-3 pt-1 pb-0.5 text-xs text-muted truncate">{{ user?.username }}</div>
			<NuxtLink to="/settings" class="menu-row" @click="emit('navigate')">
				<UIcon name="i-lucide-settings" class="size-5 text-muted" aria-hidden="true" />
				Settings
			</NuxtLink>
			<ClientOnly>
				<button type="button" class="menu-row" @click="toggleColorMode">
					<UIcon :name="isDark ? 'i-lucide-sun' : 'i-lucide-moon'" class="size-5 text-muted" aria-hidden="true" />
					{{ isDark ? "Light mode" : "Dark mode" }}
				</button>
			</ClientOnly>
			<button type="button" class="menu-row" @click="logout">
				<UIcon name="i-lucide-log-out" class="size-5 text-muted" aria-hidden="true" />
				Log out
			</button>
		</template>
	</div>
</template>

<script setup lang="ts">
/**
 * The Library popover's contents: the catalog pages and the entry query. On a
 * phone (`account`) it also carries what the desktop rail keeps at its foot:
 * Settings, the colour mode and Log out.
 */
withDefaults(defineProps<{ account?: boolean }>(), { account: false });

const emit = defineEmits<{ navigate: [] }>();

const { libraryItems } = useShellNavigation();
const { user, clear } = useUserSession();
const colorMode = useColorMode();

const isDark = computed(() => colorMode.value === "dark");

function toggleColorMode() {
	colorMode.preference = isDark.value ? "light" : "dark";
}

async function logout() {
	emit("navigate");
	await clear();
	navigateTo("/login");
}
</script>

<style scoped>
@reference "~/assets/css/main.css";

.menu-row {
	@apply flex w-full items-center gap-3 rounded-full px-3 py-2 text-left text-sm font-medium text-default cursor-pointer hover:bg-accented focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary;
}
</style>
