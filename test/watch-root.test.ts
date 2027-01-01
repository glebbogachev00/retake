/* An agent's shell drifts into a session's own folder (outputs/watch/<session>/) or into watch/: a Watch command
   run from there still finds the workspace, never takes outputs/ (which holds a watch/ of its own) for it. */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { watchRoot } from "../src/watch/root.js";

test("the workspace is found from watch/, from a session's folder and from outputs/, never outputs/ itself", () => {
  const prev = process.env.RETAKE_ROOT;
  delete process.env.RETAKE_ROOT;
  const ws = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "retake-root-")));
  try {
    const session = path.join(ws, "outputs", "watch", "invoice-20270102-0330");
    fs.mkdirSync(session, { recursive: true });
    fs.mkdirSync(path.join(ws, "watch"));
    fs.writeFileSync(path.join(ws, "watch", "invoice.mjs"), "export default async () => {};\n");
    assert.equal(watchRoot(ws), ws);
    assert.equal(watchRoot(path.join(ws, "watch")), ws);
    assert.equal(watchRoot(session), ws, "from a session's folder");
    assert.equal(watchRoot(path.join(ws, "outputs")), ws, "outputs/ has a watch/ of its own: it is not the workspace");
  } finally {
    if (prev === undefined) delete process.env.RETAKE_ROOT; else process.env.RETAKE_ROOT = prev;
    fs.rmSync(ws, { recursive: true, force: true });
  }
});
