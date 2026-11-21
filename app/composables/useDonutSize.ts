import type { MaybeElementRef } from "@vueuse/core";

/**
 * The duration donut's size in pixels, for the day summary and the entry
 * query: 325 from Tailwind's `md` up and 150 below it, the sizes its
 * placeholder's classes give it (`aspect-square w-[150px] md:w-[325px]
 * max-w-full`), but never wider than the content box of `container`, the
 * element the donut sits in.
 *
 * `md` is 48rem, and in a media query a rem is the browser's default font
 * size, so a small one brings the sidebar and the large donut together in a
 * narrow window: at Chrome's "Very small" (9px) `md` starts at 432px, which
 * leaves the donut less than 325px beside the sidebar.
 *
 * Read it only in markup inside `<ClientOnly>` or that the server never
 * renders: it is 150 on the server, but can be 325 while a desktop browser
 * hydrates (CLAUDE.md, *Sizing by screen width*).
 */
export function useDonutSize(container: MaybeElementRef) {
	const isMd = useMediaQuery("(min-width: 48rem)");
	const { width } = useElementSize(container);

	return computed(() => {
		const wanted = isMd.value ? 325 : 150;
		// The width reads 0 until the container has been measured.
		return width.value > 0 ? Math.min(wanted, Math.floor(width.value)) : wanted;
	});
}
