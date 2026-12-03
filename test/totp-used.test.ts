// An authenticator code works once: a code spent by one run is never sent again by another.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

process.env.RETAKE_TOTP_USED_FILE = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "retake-totp-")), "used.json");
const { markCodeUsed, lastUsedPeriod, waitForFreshCode } = await import("../src/watch/journeys.js");

test("a login that spent this period's code waits for the next one; another login and a later period do not", () => {
  const now = 1_764_000_015_000;                       // 15 s into a 30 s period
  const period = Math.floor(now / 30_000);
  assert.equal(waitForFreshCode("staff@portal.example.com", now), 0, "nothing spent yet");
  markCodeUsed("staff@portal.example.com", period);
  assert.equal(lastUsedPeriod("staff@portal.example.com"), period);
  const wait = waitForFreshCode("staff@portal.example.com", now);
  assert.ok(wait > 15_000 && wait <= 15_500, `waits for the next period, ${wait} ms`);
  assert.equal(waitForFreshCode("admin@portal.example.com", now), 0, "each login has its own code");
  assert.equal(waitForFreshCode("staff@portal.example.com", now + 30_000), 0, "the next period's code is fresh");
});

test("the record is shared through its file, so a second run sees what the first spent", () => {
  const now = Date.now();
  markCodeUsed("user@portal.example.com", Math.floor(now / 30_000));
  const saved = JSON.parse(fs.readFileSync(process.env.RETAKE_TOTP_USED_FILE!, "utf8"));
  assert.equal(saved["user@portal.example.com"], Math.floor(now / 30_000));
  assert.equal((fs.statSync(process.env.RETAKE_TOTP_USED_FILE!).mode & 0o777), 0o600, "only this user reads it");
});
