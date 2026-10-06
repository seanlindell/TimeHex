/**
 * The command palette's open state, shared between the layout (which owns the
 * ⌘K shortcut and renders the dialog) and any button that opens it.
 */
export function useCommandPalette() {
	const open = useState<boolean>("command-palette-open", () => false);

	return {
		open,
		show: () => { open.value = true; },
		hide: () => { open.value = false; },
	};
}
