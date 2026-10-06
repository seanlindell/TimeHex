export default defineAppConfig({
	ui: {
		// The three scales declared in assets/css/main.css. `neutral` is the
		// mint-tinted grey so every border, muted text and elevated surface Nuxt
		// UI paints on its own sits on the same paper as the tiles.
		colors: { primary: "brand", error: "blush", neutral: "mint", success: "brand", warning: "amber" },

		// Pills: buttons, inputs, selects, chips and tabs all round fully. Tiles
		// and surfaces keep the 20px radius (`rounded-lg`, via --ui-radius).
		button: {
			slots: { base: "rounded-full font-medium cursor-pointer" },
			compoundVariants: [
				// A solid button is painted in the brief's exact brand green or rose
				// and lettered in dark ink: white on either is only about 3.3:1, ink
				// is 5.6:1. It is the tile rule (black or white by luminance) applied
				// to the app's own two colours. Hover steps brighter, never darker,
				// so the ink keeps its contrast.
				{
					color: "primary",
					variant: "solid",
					class: "bg-brand-500 text-mint-950 hover:bg-brand-400 active:bg-brand-400 disabled:bg-brand-500 aria-disabled:bg-brand-500 dark:bg-brand-400 dark:hover:bg-brand-300 dark:active:bg-brand-300 dark:disabled:bg-brand-400 dark:aria-disabled:bg-brand-400",
				},
				{
					color: "error",
					variant: "solid",
					class: "bg-blush-500 text-mint-950 hover:bg-blush-400 active:bg-blush-400 disabled:bg-blush-500 aria-disabled:bg-blush-500 dark:bg-blush-400 dark:hover:bg-blush-300 dark:active:bg-blush-300 dark:disabled:bg-blush-400 dark:aria-disabled:bg-blush-400",
				},
				{ color: "warning", variant: "solid", class: "hover:bg-amber-900 active:bg-amber-900 dark:hover:bg-amber-300 dark:active:bg-amber-300" },
			],
		},
		input: { slots: { base: "rounded-full" } },
		inputNumber: { slots: { base: "rounded-full" } },
		inputDate: { slots: { base: "rounded-full" } },
		inputTime: { slots: { base: "rounded-full" } },
		select: { slots: { base: "rounded-full", content: "rounded-lg bg-elevated shadow-none" } },
		selectMenu: { slots: { base: "rounded-full", content: "rounded-lg bg-elevated shadow-none" } },
		textarea: { slots: { base: "rounded-lg" } },
		badge: { slots: { base: "rounded-full" } },
		kbd: { base: "rounded-full" },
		// Overlays are surfaces: white on the paper in light mode, the raised
		// green-black in dark. None of them is elevated — the running tile owns
		// the one shadow — so each meets the page with a 1px line instead.
		tooltip: { slots: { content: "rounded-full h-7 px-3 shadow-none bg-elevated" } },
		popover: { slots: { content: "rounded-lg shadow-none bg-elevated" } },
		dropdownMenu: { slots: { content: "rounded-lg shadow-none bg-elevated", item: "rounded-full" } },
		modal: {
			slots: { content: "bg-elevated" },
			variants: {
				fullscreen: { false: { content: "rounded-lg shadow-none" } },
				overlay: { true: { overlay: "bg-(--tiles-scrim)" } },
			},
		},
		drawer: {
			slots: { overlay: "bg-(--tiles-scrim)", content: "bg-elevated ring-0 border border-default", handle: "!bg-accented" },
			compoundVariants: [
				{ direction: "bottom", inset: false, class: { content: "rounded-t-lg" } },
			],
		},
		card: { slots: { root: "rounded-lg" } },
		alert: { slots: { root: "rounded-lg" } },
		toast: { slots: { root: "rounded-lg shadow-none bg-elevated" } },
		skeleton: { base: "rounded-lg" },
		formField: {
			slots: { label: "font-medium text-default", help: "text-muted" },
		},
		checkbox: { slots: { base: "rounded-md" } },
		calendar: { slots: { cellTrigger: "rounded-full" } },
	},
});
