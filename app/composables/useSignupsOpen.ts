/**
 * Whether this instance takes new accounts, so the public pages don't send a
 * visitor to a form that will refuse them. `POST /api/auth/signup` is still the
 * authority; a failed check reads as open and leaves the answer to it.
 */
export function useSignupsOpen() {
	const { data } = useFetch<{ Enabled: boolean }>("/api/auth/signup", { key: "signups-open" });
	return computed(() => data.value?.Enabled ?? true);
}
