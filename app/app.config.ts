export default defineAppConfig({
	ui: {
		// Instrument conventions: amber is the primary readout and control colour,
		// green is "on target", red is "over" or "failed". The ramps are defined in
		// assets/css/main.css; the shade each mode paints with is set there too.
		colors: {
			primary: "cockpit",
			neutral: "tealslate",
			success: "okgreen",
			error: "alarm",
			warning: "cockpit",
		},
		button: {
			slots: {
				base: "font-medium cursor-pointer",
			},
			// Nuxt UI hovers a solid button at 75% of its shade, which drops the
			// text under 4.5:1 on the daylight amber. Step to a fixed shade instead:
			// darker in daylight (white text), lighter in the dark (near-black text).
			compoundVariants: [
				{ color: "primary", variant: "solid", class: "text-inverted hover:bg-primary-900 active:bg-primary-900 dark:hover:bg-primary-300 dark:active:bg-primary-300" },
				{ color: "error", variant: "solid", class: "hover:bg-error-800 active:bg-error-800 dark:hover:bg-error-300 dark:active:bg-error-300" },
				{ color: "warning", variant: "solid", class: "hover:bg-primary-900 active:bg-primary-900 dark:hover:bg-primary-300 dark:active:bg-primary-300" },
				{ color: "success", variant: "solid", class: "hover:bg-success-800 active:bg-success-800 dark:hover:bg-success-300 dark:active:bg-success-300" },
			],
		},
		// Surfaces layer by luminance: a dialog is a raised panel with a line, not a shadow.
		modal: {
			slots: {
				content: "bg-muted ring ring-default shadow-none",
				title: "text-highlighted font-semibold",
			},
		},
		popover: {
			slots: {
				content: "bg-elevated ring ring-default shadow-none",
			},
		},
		dropdownMenu: {
			slots: {
				content: "bg-elevated ring ring-default shadow-none",
			},
		},
		selectMenu: {
			slots: {
				content: "bg-elevated ring ring-default shadow-none",
			},
		},
		select: {
			slots: {
				content: "bg-elevated ring ring-default shadow-none",
			},
		},
		tooltip: {
			slots: {
				content: "bg-elevated ring ring-default shadow-none text-default",
			},
		},
		toast: {
			slots: {
				root: "bg-elevated ring ring-default shadow-none",
			},
		},
		card: {
			slots: {
				root: "bg-muted ring ring-default rounded-sm shadow-none",
			},
		},
		kbd: {
			base: "readout normal-case font-medium",
		},
		commandPalette: {
			slots: {
				root: "divide-default",
				input: "[&>input]:h-12 [&>input]:text-base",
				label: "px-2 py-1.5 text-xs font-medium text-muted",
				item: "gap-2.5 px-2 py-1.5 before:rounded-sm",
				itemLabelBase: "text-highlighted [&>mark]:text-inverted [&>mark]:bg-primary",
			},
		},
	},
});
