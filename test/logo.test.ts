/* Retake's logo (31 Dec 2026): Focus point everywhere Retake signs a page or an icon; [ RETAKE ] where the name
   stands alone (the pages Retake sends, the site's closing); no trace of the old mark (tile and bars).

     RETAKE_UI=http://127.0.0.1:9 RETAKE_MODEL=none ./node_modules/.bin/tsx --test test/logo.test.ts */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { BRACKETS, FAVICON_SVG, FOCUS_SHAPES, ICON_SVG, POINT_SHAPES, lockup, markSvg, wordmark } from "../src/brand.js";

const REPO = path.join(import.meta.dirname, "..");
const read = (f: string) => fs.readFileSync(path.join(REPO, f), "utf8");

test("the marks are the decided rectangles on a 48-unit grid", () => {
  assert.deepEqual(BRACKETS, [[3, 3, 15, 6], [3, 3, 6, 15], [30, 3, 15, 6], [39, 3, 6, 15], [3, 39, 15, 6], [3, 30, 6, 15], [30, 39, 15, 6], [39, 30, 6, 15]]);
  assert.equal((POINT_SHAPES.match(/class="i"/g) || []).length, 8, "four ink brackets");
  assert.match(POINT_SHAPES, /<rect class="a" x="18" y="18" width="12" height="12"\/>$/, "an amber point in the middle");
  assert.equal((FOCUS_SHAPES.match(/class="a"/g) || []).length, 2, "the focus mark: its closing corner amber");
  assert.match(markSvg(26), /^<svg class="rt-mark" viewBox="0 0 48 48" width="26" height="26"/);
  assert.match(lockup(), /<span class="rt-word">Retake<\/span>$/);
  assert.match(wordmark(), /^<span class="rt-bracketed">.*Retake.*<\/span>$/);
  assert.match(ICON_SVG, /<rect width="48" height="48" rx="10.5" fill="#151512"\/>/, "the app icon: the mark on the ink tile");
});

test("every window page, every icon and the site carry the new mark, and none the old one", () => {
  for (const f of ["src/ui/watch.html", "src/ui/approve.html", "src/ui/prototype.html", "src/ui/chat.html"]) {
    const s = read(f);
    assert.match(s, /<svg class="rt-mark" viewBox="0 0 48 48"[^>]*>(<rect class="i"[^>]*\/>){8}<rect class="a" x="18" y="18" width="12" height="12"\/><\/svg><span class="rt-word">Retake<\/span>/, `${f}: the header's lockup`);
    assert.doesNotMatch(s, /class="tile"|class="take"|class="keep"|viewBox="0 0 64 64"/, `${f}: no old mark`);
  }
  assert.ok(read("assets/logo.svg").includes('rx="10.5" fill="#151512"'), "assets/logo.svg: the app icon, on its tile");
  // The tab icon: no tile, the brackets following the browser's theme, the amber point in both (picked 2 Jan).
  for (const f of ["assets/favicon.svg", "site/favicon.svg"]) {
    const svg = read(f).trim();
    assert.equal(svg, FAVICON_SVG, `${f}: the tab icon, word for word`);
    assert.doesNotMatch(svg, /#151512|rx=/, `${f}: no tile`);
    assert.match(svg, /\.i\{fill:#252720\}@media \(prefers-color-scheme: dark\)\{\.i\{fill:#ecebe3\}\}/, `${f}: dark brackets on light, light on dark`);
    assert.match(svg, /<rect class="a" fill="#e8b04b" x="18" y="18" width="12" height="12"\/>/, `${f}: the amber point`);
    assert.equal((svg.match(/<rect class="i"/g) || []).length, 8, `${f}: the eight bracket rects`);
  }
  assert.match(read("src/ui/server.ts"), /path\.join\(PKG_ROOT, "assets", "favicon\.svg"\)/, "the window serves the tab icon, not the app icon");
  assert.ok(JSON.parse(read("package.json")).files.includes("assets/favicon.svg"), "and it ships");
  const site = read("site/index.html");
  assert.match(site, /class="brand logo"[^>]*data-logo="point"/, "the site's logo, Focus point first");
  assert.match(site, /class="bracketed big"/, "the closing: the bracketed name");
  assert.doesNotMatch(site, /mark-tile|class="take/, "no old mark on the site");
  for (const f of ["src/watch/share.ts", "src/watch/fix-share.ts", "src/share-page.ts"]) assert.match(read(f), /wordmark\(\)/, `${f}: the name stands alone, bracketed`);
});
