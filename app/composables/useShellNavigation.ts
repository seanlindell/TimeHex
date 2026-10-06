/**
 * The five destinations the shell offers, with which one the current route is
 * under. Shared by the desktop rail and the mobile tab bar so the two never
 * disagree about what is where.
 */
export function useShellNavigation() {
	const route = useRoute();

	// "Today" is the account's day, not the device's — see useAccountTimezone.
	const { todayDateString } = useAccountTimezone();

	const items = computed(() => [
		{ label: "Home", to: "/dashboard", icon: "i-lucide-house", active: route.path === "/dashboard" },
		{ label: "Today", to: `/day/${todayDateString.value}`, icon: "i-lucide-sun", active: route.path.startsWith("/day/") },
		{ label: "Month", to: "/monthreport", icon: "i-lucide-calendar-days", active: route.path === "/monthreport" },
		{ label: "Insights", to: "/insights", icon: "i-lucide-chart-no-axes-column", active: route.path === "/insights" },
	]);

	const libraryItems = [
		{ label: "Buckets", to: "/buckets", icon: "i-lucide-archive", prefix: "/bucket" },
		{ label: "Goals", to: "/goals", icon: "i-lucide-target", prefix: "/goal" },
		{ label: "Tags", to: "/tags", icon: "i-lucide-tag", prefix: "/tag" },
		{ label: "Entry Query", to: "/entryquery", icon: "i-lucide-search", prefix: "/entryquery" },
	];

	const libraryActive = computed(() => libraryItems.some((item) => route.path.startsWith(item.prefix)));

	return { items, libraryItems, libraryActive };
}
