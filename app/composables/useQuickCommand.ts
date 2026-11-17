export function useQuickCommand() {
	const open = useState<boolean>("quick-command-open", () => false);
	return { open };
}
