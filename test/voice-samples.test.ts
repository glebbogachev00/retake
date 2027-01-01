/**
 * Voice samples are not in the package: the first press fetches one from the
 * website, checks it against the sha256 pinned in the code, and keeps it.
 * A wrong file is refused. With no network the voice can still be chosen and
 * the sample says, in plain words, that it could not load, with Try again.
 * Everything here is served from a local server: no outside network.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import type { AddressInfo } from "node:net";
import { SampleError, VOICE_SAMPLES, sampleBad, sampleFile, sampleOffline, voiceSample } from "../src/voice-samples.js";

const ROOT = path.resolve(import.meta.dirname, "..");
const SITE = path.join(ROOT, "site", "voice-samples");

/** A stand-in for the website: serves a folder, counts the requests. Port 0: one the system knows is free. */
async function site(dir: string) {
  let hits = 0;
  const server = http.createServer((q, r) => {
    hits++;
    const f = path.join(dir, path.basename(new URL(q.url!, "http://x").pathname));
    if (!fs.existsSync(f)) { r.statusCode = 404; return r.end(); }
    r.setHeader("content-type", "video/mp4");
    r.end(fs.readFileSync(f));
  });
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/voice-samples/`;
  return { base, hits: () => hits, close: () => new Promise<void>((ok) => server.close(() => ok())) };
}

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "retake-vs-"));
const sha = (f: string) => crypto.createHash("sha256").update(fs.readFileSync(f)).digest("hex");

test("the website's copies are the pinned files, named by their hash, and the package leaves them out", () => {
  for (const [name, want] of Object.entries(VOICE_SAMPLES)) {
    const f = path.join(SITE, sampleFile(name as keyof typeof VOICE_SAMPLES));
    assert.equal(sha(f), want, f);
    assert.equal(sha(path.join(ROOT, "assets", "voice-samples", `${name}.mp4`)), want, "the repo copy is the same file");
  }
  const files = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8")).files as string[];
  assert.ok(!files.some((f) => f.includes("voice-samples")), "not in the package");
  assert.ok(files.includes("assets/north-stars"), "north stars stay: small and essential");
});

test("the first press fetches the sample, checks it, and keeps it; the second needs no network", async () => {
  const s = await site(SITE), dir = tmp();
  try {
    const got = await voiceSample("aiden", { dir, base: s.base, bundled: null });
    assert.equal(got, path.join(dir, sampleFile("aiden")));
    assert.equal(sha(got), VOICE_SAMPLES.aiden);
    assert.equal(s.hits(), 1);
    await s.close();
    assert.equal(await voiceSample("aiden", { dir, base: s.base, bundled: null }), got, "kept: no fetch");
  } finally { await s.close().catch(() => {}); fs.rmSync(dir, { recursive: true, force: true }); }
});

test("two presses at once are one download", async () => {
  const s = await site(SITE), dir = tmp();
  try {
    const [a, b] = await Promise.all([voiceSample("edge", { dir, base: s.base, bundled: null }), voiceSample("edge", { dir, base: s.base, bundled: null })]);
    assert.equal(a, b);
    assert.equal(s.hits(), 1);
  } finally { await s.close(); fs.rmSync(dir, { recursive: true, force: true }); }
});

test("a file that does not match its sha256 is refused and never kept", async () => {
  const wrong = tmp(), dir = tmp();
  fs.writeFileSync(path.join(wrong, sampleFile("kokoro")), "not the sample");
  const s = await site(wrong);
  try {
    await assert.rejects(voiceSample("kokoro", { dir, base: s.base, bundled: null }), (e: Error) => e instanceof SampleError && e.message === sampleBad("Kokoro"));
    assert.deepEqual(fs.readdirSync(dir), [], "nothing kept");
  } finally { await s.close(); fs.rmSync(wrong, { recursive: true, force: true }); fs.rmSync(dir, { recursive: true, force: true }); }
});

test("offline: plain words, no command, and the voice can still be chosen", async () => {
  const s = await site(SITE);
  const base = s.base;
  await s.close();   // nothing answers there now
  const dir = tmp();
  try {
    await assert.rejects(voiceSample("edge", { dir, base, bundled: null, timeoutMs: 3000 }), (e: Error) => e instanceof SampleError && e.message === sampleOffline("Edge"));
    assert.equal(sampleOffline("Edge"), "The Edge sample couldn’t load. Check the internet connection, then try again. You can still choose Edge.");
    assert.doesNotMatch(sampleOffline("Edge") + sampleBad("Edge"), /npm|npx|retake |run /);
    // The window says the same words, with its Try again button beside them.
    const html = fs.readFileSync(path.join(ROOT, "src", "ui", "chat.html"), "utf8");
    assert.ok(html.includes("`The ${v} sample couldn’t load. Check the internet connection, then try again. You can still choose ${v}.`"), "the window's line is the module's");
    assert.match(html, /id="voice-demo-retry">Try again</);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test("a clone of the repo plays its own copy, with no network", async () => {
  const dir = tmp();
  try {
    const got = await voiceSample("kokoro", { dir, base: "http://127.0.0.1:9/none/", bundled: path.join(ROOT, "assets", "voice-samples") });
    assert.equal(got, path.join(ROOT, "assets", "voice-samples", "kokoro.mp4"));
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
