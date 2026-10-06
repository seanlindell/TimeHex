export default defineAppConfig({
	ui: {
		// `brand` is the palette in assets/css/main.css; the shade per mode is set
		// there too (700 in light, 400 in dark).
		colors: { primary: "brand", neutral: "slate" },
		button: {
			slots: { base: "font-medium" },
			// Nuxt UI hovers a solid button at 75% of its shade, which drops white
			// text under 4.5:1 on the mid shades light mode uses. Step to a fixed
			// darker shade instead (and a lighter one in dark mode, where the
			// button text is near-black).
			compoundVariants: [
				{ color: "primary", variant: "solid", class: "hover:bg-primary-800 active:bg-primary-800 dark:hover:bg-primary-300 dark:active:bg-primary-300" },
				{ color: "error", variant: "solid", class: "hover:bg-error-800 active:bg-error-800 dark:hover:bg-error-300 dark:active:bg-error-300" },
				{ color: "warning", variant: "solid", class: "hover:bg-warning-900 active:bg-warning-900 dark:hover:bg-warning-300 dark:active:bg-warning-300" },
			],
		},
		// Every floating surface is a quiet one: 1px line, 10px corners, no shadow.
		// Nuxt UI sets some of these classes in a variant rather than the slot, and
		// a variant wins over a slot override, so those are overridden as variants.
		modal: {
			slots: {
				title: "display text-xl text-highlighted",
				description: "text-muted",
			},
			variants: {
				fullscreen: { false: { content: "rounded-surface border border-default ring-0 shadow-none divide-default" } },
			},
		},
		card: {
			slots: { root: "rounded-surface" },
			variants: {
				variant: { outline: { root: "bg-default ring-0 border border-default shadow-none" } },
			},
		},
		popover: { slots: { content: "rounded-surface border border-default ring-0 shadow-none" } },
		dropdownMenu: {
			slots: {
				content: "rounded-surface border border-default ring-0 shadow-none p-1 min-w-44",
				item: "rounded-md",
			},
		},
		tooltip: { slots: { content: "rounded-md ring-0 border border-default shadow-none" } },
		toast: { slots: { root: "rounded-surface ring-0 border border-default shadow-none" } },
		alert: { slots: { root: "rounded-surface" } },
		formField: { slots: { label: "font-medium text-highlighted", help: "text-muted", description: "text-muted" } },
		input: { slots: { root: "w-full" } },
		select: { slots: { base: "w-full", content: "ring-0 border border-default shadow-none" } },
		selectMenu: { slots: { base: "w-full", content: "ring-0 border border-default shadow-none" } },
	},
});
