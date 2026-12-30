export default defineAppConfig({
	ui: {
		// The brand green. Shades per mode are set in assets/css/main.css.
		colors: { primary: "emerald", neutral: "pine" },
		button: {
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
		// A dialog dims the page behind it rather than bleaching it, and its title
		// reads as the heading it is. On a very short screen the dialog scrolls as
		// one piece: a fixed header and footer would leave its body no room.
		modal: {
			slots: {
				title: "display font-extrabold text-xl text-highlighted",
				description: "mt-1.5 text-muted text-sm text-pretty",
				header: "shrink-0",
				footer: "shrink-0",
			},
			variants: {
				overlay: { true: { overlay: "bg-neutral-950/50 dark:bg-black/65" } },
				fullscreen: { false: { content: "rounded-2xl" } },
				scrollable: { false: { content: "short:overflow-y-auto", body: "short:flex-none short:overflow-visible" } },
			},
		},
		slideover: {
			slots: { overlay: "bg-neutral-950/50 dark:bg-black/65", title: "display font-extrabold text-xl text-highlighted" },
		},
		// Nuxt UI defaults select placeholders to `text-dimmed`, which falls
		// below 4.5:1 contrast in light mode and dark mode (MOB-9).
		select: {
			slots: {
				placeholder: "truncate text-muted",
			},
		},
		selectMenu: {
			slots: {
				placeholder: "truncate text-muted",
			},
		},
	},
});
