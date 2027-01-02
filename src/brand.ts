/** Retake's own look, for pages that leave the window: the share pages.
    The same stylesheet the window uses (src/ui/brand.css), put inline so a
    shared page stands on its own, with nothing loaded from anywhere. */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));

/** The window's stylesheet: paper and ink, amber, REC red, labels, frames. */
export function brandCss(): string {
  return fs.readFileSync(path.join(HERE, "ui", "brand.css"), "utf8");
}

/** Retake's marks, on a 48-unit grid, from rectangles only (decided 31 Dec 2026: a family of three).
    The four corner brackets of a camera's focus frame, stroke 6, arm 15, 3 in from the edge. */
export const BRACKETS = [[3, 3, 15, 6], [3, 3, 6, 15], [30, 3, 15, 6], [39, 3, 6, 15], [3, 39, 15, 6], [3, 30, 6, 15], [30, 39, 15, 6], [39, 30, 6, 15]] as const;
const rect = ([x, y, w, h]: readonly number[], cls: string, fill?: string) => `<rect class="${cls}"${fill ? ` fill="${fill}"` : ""} x="${x}" y="${y}" width="${w}" height="${h}"/>`;
/** Focus point, the main logo: the four brackets in ink and an amber point, 12 × 12, in the middle. */
export const POINT_SHAPES = BRACKETS.map((r) => rect(r, "i")).join("") + rect([18, 18, 12, 12], "a");
/** Focus mark: the brackets, the closing corner in amber. */
export const FOCUS_SHAPES = BRACKETS.map((r, k) => rect(r, k >= 6 ? "a" : "i")).join("");
/** For older callers: the main mark's shapes. */
export const MARK_SHAPES = POINT_SHAPES;

/** The mark as an inline SVG, at a size: ink brackets in the page's ink, the point in amber (brand.css .rt-mark). */
export const markSvg = (size: number, shapes: string = POINT_SHAPES) => `<svg class="rt-mark" viewBox="0 0 48 48" width="${size}" height="${size}" aria-hidden="true" focusable="false">${shapes}</svg>`;

/** The header's lockup: the mark and the name in condensed capitals. */
export const lockup = (size = 26) => `${markSvg(size)}<span class="rt-word">Retake</span>`;

/** The bracketed name, where the name stands alone: [ RETAKE ], its closing corner amber (brand.css .rt-bracketed). */
export const wordmark = () => `<span class="rt-bracketed"><i class="b l" aria-hidden="true"></i>Retake<i class="b r" aria-hidden="true"></i></span>`;

/** The app icon and favicon: the mark on the ink tile. */
export const ICON_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48"><rect width="48" height="48" rx="10.5" fill="#151512"/>${BRACKETS.map((r) => rect(r, "i", "#ecebe3")).join("")}${rect([18, 18, 12, 12], "a", "#e8b04b")}</svg>`;

/** The tab icon (picked 2 Jan 2027, "No tile, follows the theme"): the mark with no tile, its brackets dark on a
    light tab bar and light on a dark one, the amber point in both. assets/favicon.svg and site/favicon.svg are this,
    word for word (test/logo.test.ts). The .ico and .png stay on the tile: they can't follow the theme. */
export const FAVICON_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48"><style>.i{fill:#252720}@media (prefers-color-scheme: dark){.i{fill:#ecebe3}}</style>${BRACKETS.map((r) => rect(r, "i")).join("")}${rect([18, 18, 12, 12], "a", "#e8b04b")}</svg>`;

/** A favicon link for a page with no server behind its assets. */
export const markFavicon = () => `<link rel="icon" href="data:image/svg+xml,${encodeURIComponent(FAVICON_SVG)}">`;
