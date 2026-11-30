/**
 * What "desktop" means, in one place.
 *
 * Wide enough for two panes, *and* driven by a mouse or trackpad. The pointer
 * half is the point: an iPad held in landscape is 1024px wide and a phone on
 * its side is wider than that, and neither should be handed a layout built for
 * hovering. They keep the touch layout, exactly as it was drawn for the phone.
 *
 * This file imports nothing so that `tailwind.config.ts` can read it. The same
 * string is the `desk:` variant in CSS (`@screen desk`, `desk:flex`) and the
 * argument to `matchMedia` in `useIsDesktop`, so the two cannot disagree about
 * where the line is.
 */
export const DESKTOP_QUERY = "(min-width: 1024px) and (pointer: fine)";
