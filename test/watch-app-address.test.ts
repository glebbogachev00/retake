/**
 * A Watch run checks the address the app is really on. A journey that takes its address from the environment
 * (`process.env.LARKSPUR_URL || "http://…"`, in a file of its own it imports) goes wherever that says when it
 * runs; the pages of an old run, on a port the app has since left, must not decide whether the app is running.
 * Found on the 0.24 sample: Larkspur started on 4497, its normal recorded on another port, every test
 * "not checked" though the app was up.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import { journeyOrigin } from "../src/watch/deploys.js";
import { prepareApps } from "../src/watch/app-start.js";

const PORT = Number(process.env.APP_ADDRESS_TEST_PORT || 4494);

function workspace(): { root: string; file: string } {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "retake-app-address-"));
  const dir = path.join(root, "watch", "larkspur");
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "project.json"), JSON.stringify({ name: "Larkspur" }));
  fs.writeFileSync(path.join(dir, "_larkspur.mjs"), "export const APP = process.env.RETAKE_TEST_LARKSPUR || 'http://127.0.0.1:4471';\n");
  const file = path.join(dir, "book-a-room.mjs");
  fs.writeFileSync(file, "import { APP } from './_larkspur.mjs';\nexport const title = 'Book a room';\nexport default async function (page) { await page.goto(APP + '/'); }\n");
  // Its normal was recorded while the app was on another port.
  const base = path.join(root, "watch", ".journeys", "book-a-room", "baseline");
  fs.mkdirSync(base, { recursive: true });
  fs.writeFileSync(path.join(base, "snapshots.json"), JSON.stringify({ acceptedAt: "2026-12-30T16:31:00.000Z", steps: [{ n: 1, url: "http://127.0.0.1:50964/today", result: "pass" }] }));
  return { root, file };
}

test("the address comes from what the journey's code will use, not from an old run's pages", () => {
  const { root, file } = workspace();
  const was = process.env.RETAKE_TEST_LARKSPUR;
  try {
    process.env.RETAKE_TEST_LARKSPUR = `http://127.0.0.1:${PORT}`;
    assert.equal(journeyOrigin(root, { name: "book-a-room", file }), `http://127.0.0.1:${PORT}`, "the environment it runs with");
    delete process.env.RETAKE_TEST_LARKSPUR;
    assert.equal(journeyOrigin(root, { name: "book-a-room", file }), "http://127.0.0.1:4471", "else the address its code falls back to");
  } finally {
    if (was === undefined) delete process.env.RETAKE_TEST_LARKSPUR; else process.env.RETAKE_TEST_LARKSPUR = was;
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("an app that is up where the journey goes is checked, never left out as not running", async () => {
  const { root, file } = workspace();
  const server = http.createServer((_q, r) => r.end("ok")).listen(PORT, "127.0.0.1");
  await new Promise((ok) => server.once("listening", ok));
  const was = process.env.RETAKE_TEST_LARKSPUR;
  try {
    process.env.RETAKE_TEST_LARKSPUR = `http://127.0.0.1:${PORT}`;
    const said: string[] = [];
    const r = await prepareApps({ root, journeys: [{ name: "book-a-room", file }], say: (l) => said.push(l) });
    assert.equal(r.down.size, 0, `left out: ${[...r.down.values()].map((d) => d.origin).join(", ")} · ${said.join(" | ")}`);
    r.stop();
  } finally {
    if (was === undefined) delete process.env.RETAKE_TEST_LARKSPUR; else process.env.RETAKE_TEST_LARKSPUR = was;
    server.close();
    fs.rmSync(root, { recursive: true, force: true });
  }
});
