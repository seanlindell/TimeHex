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
				// Nuxt UI hovers a solid button at 75% of its shade, which drops the
				// white label under 4.5:1 on the brand green. Step to a fixed darker
				// shade instead (lighter in dark mode, where the label is near-black).
				{ color: "primary", variant: "solid", class: "hover:bg-brand-700 active:bg-brand-700 dark:hover:bg-brand-300 dark:active:bg-brand-300" },
				{ color: "error", variant: "solid", class: "hover:bg-blush-700 active:bg-blush-700 dark:hover:bg-blush-300 dark:active:bg-blush-300" },
				{ color: "warning", variant: "solid", class: "hover:bg-amber-800 active:bg-amber-800 dark:hover:bg-amber-300 dark:active:bg-amber-300" },
			],
		},
		input: { slots: { base: "rounded-full" } },
		inputNumber: { slots: { base: "rounded-full" } },
		inputDate: { slots: { base: "rounded-full" } },
		inputTime: { slots: { base: "rounded-full" } },
		select: { slots: { base: "rounded-full", content: "rounded-lg" } },
		selectMenu: { slots: { base: "rounded-full", content: "rounded-lg" } },
		textarea: { slots: { base: "rounded-lg" } },
		badge: { slots: { base: "rounded-full" } },
		kbd: { slots: { base: "rounded-full" } },
		tooltip: { slots: { content: "rounded-full h-7 px-3 shadow-none" } },
		popover: { slots: { content: "rounded-lg shadow-none" } },
		dropdownMenu: { slots: { content: "rounded-lg shadow-none", item: "rounded-full" } },
		modal: {
			variants: { fullscreen: { false: { content: "rounded-lg shadow-none" } } },
		},
		drawer: {
			slots: { content: "bg-default ring-0 border border-default", handle: "!bg-accented" },
			compoundVariants: [
				{ direction: "bottom", inset: false, class: { content: "rounded-t-lg" } },
			],
		},
		card: { slots: { root: "rounded-lg" } },
		alert: { slots: { root: "rounded-lg" } },
		toast: { slots: { root: "rounded-lg" } },
		skeleton: { base: "rounded-lg" },
		formField: {
			slots: { label: "font-medium text-default", help: "text-muted" },
		},
		checkbox: { slots: { base: "rounded-md" } },
		radioGroup: { slots: { base: "rounded-full" } },
		switch: { slots: { base: "rounded-full" } },
		calendar: { slots: { cell: "rounded-full", cellTrigger: "rounded-full" } },
	},
});
