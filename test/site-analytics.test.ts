/* Website visits are counted with Vercel Web Analytics — the website only. Each public page loads Vercel's
   script from its own origin, only over https (a local preview asks nothing), sets no cookie, and nothing in
   the app, the CLI or the offline review samples (whose page promises it asks no server) carries it. */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const PUBLIC = ["site/index.html", "site/rerun-proof.html", "site/layout-b/index.html", "site/docs/index.html", "site/docs/watch.html", "site/compare/index.html", "site/guides/index.html", "site/guides/keep-your-demo-up-to-date/index.html", "site/guides/record-a-product-demo-with-claude-code/index.html", "site/guides/test-a-web-app-with-an-ai-agent/index.html"];
const SEALED = ["site/check-the-fix.html", "site/check-the-limit.html", "site/duechaser.html", "site/reviews/folio-supply.html"];

test("every public page counts visits, in its head, from its own origin, only over https", () => {
  for (const f of PUBLIC) {
    const html = fs.readFileSync(f, "utf8");
    const head = html.slice(0, html.indexOf("</head>"));
    assert.equal((html.match(/\/_vercel\/insights\/script\.js/g) ?? []).length, 1, f);
    assert.ok(head.includes("/_vercel/insights/script.js"), `${f}: in the head`);
    assert.match(head, /window\.va=window\.va\|\|function\(\)\{\(window\.vaq=window\.vaq\|\|\[\]\)\.push\(arguments\)\}/, `${f}: the queue`);
    assert.match(head, /location\.protocol==='https:'/, `${f}: never on a local preview`);
    assert.doesNotMatch(html, /document\.cookie/, `${f}: no cookie`);
  }
});

test("the sealed review samples and the app carry no analytics", () => {
  for (const f of SEALED) assert.doesNotMatch(fs.readFileSync(f, "utf8"), /_vercel\/insights/, f);
  const walk = (d: string): string[] => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]);
  for (const f of walk("src")) assert.doesNotMatch(fs.readFileSync(f, "utf8"), /_vercel\/insights|vercel\/analytics/, f);
});
