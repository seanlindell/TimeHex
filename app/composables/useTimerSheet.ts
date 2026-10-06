/**
 * The one timer start sheet, mounted once in the default layout.
 *
 * Several things open it — the mobile tab bar's Timer button, the ⌘S shortcut,
 * the running tile's "Switch" action — so its open state is app-wide rather
 * than owned by any one of them.
 */
export function useTimerSheet() {
	const open = useState<boolean>("timer-sheet-open", () => false);

	function show() {
		open.value = true;
	}

	function hide() {
		open.value = false;
	}

	return { open, show, hide };
}
