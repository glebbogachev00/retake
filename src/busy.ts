/**
 * Is Retake recording or running anything on this computer right now?
 *
 * Updating Retake replaces its files. Doing that under a recording, a render
 * or a Watch run would swap the code out from under it halfway, so an update
 * waits until no Retake process anywhere has a run going. Each run marks
 * itself with one small file in Retake's own state folder, named by its pid,
 * and takes it away when it ends. A file whose process is gone counts for
 * nothing (a crash leaves one behind; it is cleared the next time anyone looks).
 *
 * Under the test runner nothing is marked unless the test chose a state
 * folder of its own (RETAKE_STATE_DIR): tests must never write into the
 * person's real one.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

/** Retake's own state folder (logins and update checks live here too). */
export function stateDir(env: NodeJS.ProcessEnv = process.env): string {
  if (env.RETAKE_STATE_DIR) return path.resolve(env.RETAKE_STATE_DIR);
  if (process.platform === "win32") return path.join(env.APPDATA || path.join(os.homedir(), "AppData", "Roaming"), "retake");
  return path.join(env.XDG_CONFIG_HOME || path.join(os.homedir(), ".config"), "retake");
}

/** Tests write state only where they said to. */
export const stateWritable = (env: NodeJS.ProcessEnv = process.env) => !env.NODE_TEST_CONTEXT || !!env.RETAKE_STATE_DIR;

const busyDir = (dir: string) => path.join(dir, "busy");
const alive = (pid: number) => { try { process.kill(pid, 0); return true; } catch (e) { return (e as NodeJS.ErrnoException).code === "EPERM"; } };

let held = 0;
let heldIn = "";
const clearOwn = () => { try { if (heldIn) fs.rmSync(path.join(busyDir(heldIn), String(process.pid)), { force: true }); } catch { /* going away anyway */ } };

/** Mark this process as running something until the returned function is
    called. Nested marks (a render inside a recording) count once. */
export function markBusy(what: string, dir = stateDir()): () => void {
  if (!stateWritable()) return () => {};
  held++;
  if (held === 1) {
    try {
      fs.mkdirSync(busyDir(dir), { recursive: true });
      fs.writeFileSync(path.join(busyDir(dir), String(process.pid)), JSON.stringify({ pid: process.pid, what, since: new Date().toISOString() }) + "\n");
      heldIn = dir;
      process.once("exit", clearOwn);
    } catch { /* an update may then run alongside; the run itself is unaffected */ }
  }
  let done = false;
  return () => {
    if (done) return;
    done = true;
    held = Math.max(0, held - 1);
    if (held === 0) { clearOwn(); heldIn = ""; process.off("exit", clearOwn); }
  };
}

/** The pids with a run going now, in any workspace. Marks left by processes
    that are gone are removed. */
export function busyRuns(dir = stateDir()): number[] {
  let names: string[] = [];
  try { names = fs.readdirSync(busyDir(dir)); } catch { return []; }
  const out: number[] = [];
  for (const n of names) {
    const pid = Number(n);
    if (!Number.isInteger(pid) || pid <= 0) continue;
    if (alive(pid)) out.push(pid);
    else try { fs.rmSync(path.join(busyDir(dir), n), { force: true }); } catch { /* someone else cleared it */ }
  }
  return out;
}
