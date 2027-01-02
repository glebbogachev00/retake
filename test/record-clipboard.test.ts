/** A Copy button in the app works in a recording as it does in the person's own browser: the take shows its answer
    ("Copied"), not the way round a refused clipboard (2 Jan: Screening's recorded runs of "Or ask your coding agent"
    read "Selected: press ⌘C"). The headless browser's clipboard is its own, in memory: the Mac's pasteboard is never
    written. */
import "../src/browser-home.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import type { AddressInfo } from "node:net";
import { record } from "../src/record.js";
import { loadManifest } from "../src/manifest.js";

const PAGE = `<!doctype html><title>Copy</title><body style="margin:0;font:16px system-ui;background:#fff;padding:40px">
<code id="words">Record a demo of my app with Retake</code> <button id="copy">Copy</button> <p id="said"></p>
<script>
document.getElementById('copy').onclick = async () => {
  try { await navigator.clipboard.writeText(document.getElementById('words').textContent); document.getElementById('said').textContent = 'Copied'; }
  catch (e) { document.getElementById('said').textContent = 'Refused'; }
};
</script></body>`;
const server = http.createServer((_q, r) => { r.writeHead(200, { "content-type": "text/html" }); r.end(PAGE); });
let port = 0;
test.before(() => new Promise<void>((ok) => server.listen(0, "127.0.0.1", () => { port = (server.address() as AddressInfo).port; ok(); })));
test.after(() => new Promise<void>((ok) => { server.close(() => ok()); }));

/** How many times the Mac's pasteboard has changed: read without reading what is on it. Null off a Mac. */
const changes = (): number | null => {
  if (process.platform !== "darwin") return null;
  try { return Number(execFileSync("osascript", ["-l", "JavaScript", "-e", 'ObjC.import("AppKit"); $.NSPasteboard.generalPasteboard.changeCount'], { encoding: "utf8" }).trim()); } catch { return null; }
};

test("a Copy button in a recording is answered as in the person's browser, and the person's clipboard is never written", { timeout: 120_000 }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "record-clipboard-"));
  const f = path.join(dir, "t.yaml");
  fs.writeFileSync(f, [
    "name: t", `url: http://127.0.0.1:${port}/`, "preset: draft", "waitForSelector: \"#copy\"",
    "steps:", "  - { action: scene, label: a }", "  - { action: click, selector: \"#copy\" }",
    "  - { action: waitFor, selector: \"#said:has-text('Copied')\" }", "  - { action: wait, ms: 300 }",
  ].join("\n"));
  const out = path.join(dir, "out");
  fs.mkdirSync(out);
  const before = changes();
  const take = await record(loadManifest(f).manifest, { outDir: out, manifestDir: dir, headed: false, log: () => {} });
  assert.ok(take.ok, `the Copy button said Copied: ${take.timeline.filter((e) => !e.ok).map((e) => `${e.summary}: ${e.error}`).join("; ") || take.partial || ""}`);
  if (before !== null) assert.equal(changes(), before, "the Mac's pasteboard did not change");
});
