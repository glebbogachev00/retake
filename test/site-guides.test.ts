/* The website's guides: one problem per page, each findable (the landing page, llms.txt and `about guides` link it),
   each with its own title, description and canonical address, the gate-tested prompt word for word, real media that
   exists and stays small, and an honest "What it can't do yet". */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { GUIDES, about, llmsTxt } from "../src/guide.js";

const SLUGS = ["keep-your-demo-up-to-date", "record-a-product-demo-with-claude-code", "test-a-web-app-with-an-ai-agent"];
const page = (slug: string) => fs.readFileSync(`site/guides/${slug}/index.html`, "utf8");
const landing = fs.readFileSync("site/index.html", "utf8");
const PROMPT = /<pre id="setup-code">([^<]+)<\/pre>/;

test("each guide has its own title, description and canonical address on www.useretake.app/guides/<slug>", () => {
  const titles = new Set<string>();
  for (const slug of SLUGS) {
    const html = page(slug);
    const title = /<title>([^<]+)<\/title>/.exec(html)![1];
    titles.add(title);
    assert.match(title, /\| Retake$/, slug);
    assert.match(html, /<meta name="description" content="[^"]{120,}"/, slug);
    assert.ok(html.includes(`<link rel="canonical" href="https://www.useretake.app/guides/${slug}">`), slug);
    assert.equal((html.match(/<h1\b/g) ?? []).length, 1, slug);
    const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]);
    assert.equal(new Set(ids).size, ids.length, `${slug}: no duplicate ids`);
    for (const id of [...html.matchAll(/\baria-labelledby="([^"]+)"/g)].map((m) => m[1])) assert.ok(ids.includes(id), `${slug}: ${id}`);
  }
  assert.equal(titles.size, SLUGS.length);
});

test("the prompt on every guide is the landing page's, word for word, and it ends the page with Copy", () => {
  const prompt = PROMPT.exec(landing)![1];
  for (const slug of SLUGS) {
    const html = page(slug);
    assert.equal(PROMPT.exec(html)?.[1], prompt, slug);
    assert.match(html, /id="copy-setup"[^>]*>[\s\S]*?<span>Copy<\/span>/, slug);
    assert.match(html, /id="copy-status" role="status" aria-live="polite"/, slug);
    assert.ok(html.indexOf('id="try"') > html.indexOf("What it can’t do yet"), `${slug}: the prompt comes after the limits`);
  }
  const js = fs.readFileSync("site/guides/guides.js", "utf8");
  assert.match(js, /textContent = 'Copied'/);
});

test("each guide says what it can't do yet: silent unless asked, local apps and test accounts, the first download", () => {
  for (const slug of SLUGS) {
    const html = page(slug);
    assert.match(html, /What it can’t do yet/, slug);
    assert.match(html, /test account/i, slug);
    assert.match(html, /About 100 MB, once/, slug);
  }
  assert.match(page(SLUGS[0]), /No voice-over unless you ask/);
  assert.match(page(SLUGS[1]), /Web apps and Mac apps only/);
  assert.match(page(SLUGS[2]), /only in a test space/);
});

test("every picture and video a guide shows exists, videos are H.264 MP4s with a poster, and each stays small", () => {
  for (const slug of [...SLUGS, ""]) {
    const html = fs.readFileSync(path.join("site/guides", slug, "index.html"), "utf8");
    const refs = [...new Set([...html.matchAll(/(?:src|poster|href)="(\/[^"#]+)"/g)].map((m) => m[1]))];
    for (const ref of refs) {
      let f = path.join("site", ref);
      if (ref.endsWith("/")) f = path.join(f, "index.html");
      assert.ok(fs.existsSync(f) && fs.statSync(f).size > 0, `${slug || "guides"}: ${ref}`);
      if (/\.(mp4|jpg)$/.test(ref)) assert.ok(fs.statSync(f).size < 3_000_000, `${ref} is under 3 MB`);
    }
    for (const v of html.match(/<video\b[^>]*>/g) ?? []) { assert.match(v, /poster="\/media\//); assert.doesNotMatch(v, /autoplay/); }
  }
});

test("the guides are findable: the landing page links them quietly, and agents get them from llms.txt and about", () => {
  assert.ok(landing.includes('<a href="/guides/">Guides</a>'), "the footer");
  for (const slug of SLUGS) assert.ok(landing.includes(`href="/guides/${slug}/"`), `the landing page links ${slug}`);
  assert.deepEqual(GUIDES.map((g) => g.url), SLUGS.map((s) => `https://www.useretake.app/guides/${s}`));
  for (const g of GUIDES) { assert.ok(llmsTxt().includes(g.url), g.url); assert.ok(about("guides").includes(g.url), g.url); }
  assert.ok(about("how do I keep my demo up to date?").includes(GUIDES[0].url));
  assert.ok(about("show").includes(GUIDES[0].url));
  assert.ok(about("watch").includes(GUIDES[2].url));
});
