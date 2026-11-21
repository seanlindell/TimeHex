// The control that opened Quick entry, so closing it returns focus there.
// Client-only: it is set from a click or a key press.
let opener: HTMLElement | null = null;

export function useQuickCommand() {
	const open = useState<boolean>("quick-command-open", () => false);
	/**
	 * Opens Quick entry from `from`, or from whatever has focus. Safari does
	 * not focus a button it clicks, so a button passes itself.
	 */
	function show(from?: HTMLElement | null) {
		opener =
			from ??
			(document.activeElement instanceof HTMLElement
				? document.activeElement
				: null);
		open.value = true;
	}
	/** The opener `show` recorded, once. */
	function takeOpener(): HTMLElement | null {
		const element = opener;
		opener = null;
		return element;
	}
	return { open, show, takeOpener };
}
