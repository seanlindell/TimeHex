import type { MaybeElementRef } from "@vueuse/core";

/** Below Tailwind's `md`, and the least the donut is ever drawn at. */
const SMALL_DONUT = 150;
/** From `md` up. */
const LARGE_DONUT = 325;

/**
 * The duration donut's size in pixels, for the day summary and the entry
 * query: 325 from Tailwind's `md` up and 150 below it, but never wider than
 * the content box of `container`, the element the donut sits in, unless that
 * is narrower than 150. These are the sizes its placeholder's classes give it
 * (`aspect-square w-[150px] md:w-[325px] max-w-full min-w-[150px]`).
 *
 * `md` is 48rem, and in a media query a rem is the browser's default font
 * size, so a small one brings the sidebar and the large donut together in a
 * narrow window: at Chrome's "Very small" (9px) `md` starts at 432px, which
 * leaves the donut less than 325px beside the sidebar. A very large default
 * font can leave a box narrower than the small donut; it then overflows the
 * box, as it did before the cap, rather than shrinking too small to draw.
 *
 * Read it only in markup inside `<ClientOnly>` or that the server never
 * renders: it is 150 on the server, but can be 325 while a desktop browser
 * hydrates (CLAUDE.md, *Sizing by screen width*).
 */
export function useDonutSize(container: MaybeElementRef) {
	const isMd = useMediaQuery("(min-width: 48rem)");
	const { width } = useElementSize(container);

	return computed(() => {
		const wanted = isMd.value ? LARGE_DONUT : SMALL_DONUT;
		// The width reads 0 until the container has been measured.
		if (width.value <= 0) return wanted;
		return Math.max(SMALL_DONUT, Math.min(wanted, Math.floor(width.value)));
	});
}
