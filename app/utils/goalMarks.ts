/** How each answer of `calendarGoalMark` is drawn and read out. The icon names are whole literals, for the icon bundle (nuxt.config.ts). */
export const goalMarks = {
	"✅": { icon: "i-lucide-check", class: "text-primary", label: "met" },
	"❌": { icon: "i-lucide-x", class: "text-error", label: "missed" },
	"—": { icon: "i-lucide-minus", class: "text-muted", label: "in progress" },
} as const;
