export interface NavItem {
	label: string;
	icon: string;
	to: string;
	/** A path prefix that also marks the item as current: every day is "Day Summary", every goal form is "Goals". */
	match: RegExp;
}

/** The signed-in app's pages, in the order the sidebar and the phone's menu list them. */
export function mainNavigation(today: string): { track: NavItem[]; categorize: NavItem[] } {
	return {
		track: [
			{ label: "Dashboard", icon: "i-lucide-layout-dashboard", to: "/dashboard", match: /^\/dashboard/ },
			{ label: "Day Summary", icon: "i-lucide-sun", to: `/day/${today}`, match: /^\/(day|entry)(\/|$)/ },
			{ label: "Month Report", icon: "i-lucide-calendar-days", to: "/monthreport", match: /^\/monthreport/ },
			{ label: "Entry Query", icon: "i-lucide-search", to: "/entryquery", match: /^\/entryquery/ },
		],
		categorize: [
			// Buckets first: everything else needs one.
			{ label: "Buckets", icon: "i-lucide-archive", to: "/buckets", match: /^\/bucket/ },
			{ label: "Goals", icon: "i-lucide-target", to: "/goals", match: /^\/goal/ },
			{ label: "Tags", icon: "i-lucide-tag", to: "/tags", match: /^\/tag/ },
		],
	};
}

export const settingsNavigation: NavItem = { label: "Settings", icon: "i-lucide-settings", to: "/settings", match: /^\/settings/ };
