/**
 * Whether this instance shows the full landing page and the pricing page
 * (`NUXT_PUBLIC_MARKETING_PAGES`). Off unless it is exactly `true`, because
 * they describe the hosted plan, which isn't on sale yet: `/` is then a short
 * welcome page, `/pricing` a 404, and nothing links to it.
 */
export function useMarketingPages(): boolean {
	return useRuntimeConfig().public.marketingPages === true;
}
