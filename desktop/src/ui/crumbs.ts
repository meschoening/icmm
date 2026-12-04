/**
 * A breadcrumb link's `activeOptions`. A breadcrumb ends at the page's parent, since the heading
 * under it names the page (#632), so every crumb links somewhere above the page. TanStack marks a
 * link to any parent of the current path active, `aria-current="page"` and all: matching exactly
 * keeps that off, and the nav holds plain links.
 */
export const CRUMB = { exact: true } as const;
