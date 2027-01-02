/** The workspace a Watch command works in: RETAKE_ROOT; this folder, or the nearest one above it, that
    holds watch/; else the last one a Watch command used. An agent's shell drifts (into a clone, a scratch
    folder, a session's own folder under outputs/watch/), and a share or a list from there said "is not a
    project, a journey or a session" or "no journeys yet". The outputs folder holds a watch/ of its own (the
    sessions), so it is never taken for the workspace: its parent is. */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { stateDir } from "../busy.js";

const isDir = (p: string) => { try { return fs.statSync(p).isDirectory(); } catch { return false; } };

export function watchRoot(cwd = process.cwd()): string {
  const last = path.join(stateDir(), "last-watch-workspace");
  const keep = (r: string) => { if (!process.env.NODE_TEST_CONTEXT) { try { fs.mkdirSync(path.dirname(last), { recursive: true }); fs.writeFileSync(last, r + "\n"); } catch { /* only a convenience */ } } return r; };
  if (process.env.RETAKE_ROOT) return path.resolve(process.env.RETAKE_ROOT.replace(/^~/, os.homedir()));
  for (let d = path.resolve(cwd); ; d = path.dirname(d)) {
    if (path.basename(d) !== "outputs" && isDir(path.join(d, "watch"))) return keep(d);
    if (path.dirname(d) === d) break;
  }
  try {
    const r = fs.readFileSync(last, "utf8").trim();
    if (r && isDir(path.join(r, "watch"))) { process.stderr.write(`(the Watch workspace at ${r.replace(os.homedir(), "~")}: this folder has no watch/)\n`); return r; }
  } catch { /* none yet */ }
  return cwd;
}
