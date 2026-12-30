/**
 * Updating a developer's copy of Retake: a git clone, or the clone an
 * `npm link` points at.
 *
 * It is never moved by itself. The person presses Update (in the window, or
 * runs `retake update`), and even then it only fast-forwards when nothing of
 * theirs can be lost: no commits of their own on the branch, no local change
 * to a file the update also changes, no untracked file where the update puts
 * one. Otherwise it says exactly which, in plain words, and touches nothing.
 * After the fast-forward it rebuilds, so `dist/` is the code that was pulled.
 */
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { busyRuns, stateDir } from "./busy.js";
import { changeState, versionAt } from "./update.js";

type Ran = { code: number | null; out: string; err: string };
export type Runner = (cmd: string, args: string[], cwd: string, timeoutMs?: number) => Promise<Ran>;

export const run: Runner = (cmd, args, cwd, timeoutMs = 120_000) => new Promise((done) => {
  let out = "", err = "";
  let child: ReturnType<typeof spawn>;
  try {
    child = spawn(cmd, args, { cwd, stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, GIT_TERMINAL_PROMPT: "0", npm_config_update_notifier: "false" }, shell: process.platform === "win32" && cmd === "npm" });
  } catch (e) { return done({ code: 1, out, err: (e as Error).message }); }
  const t = setTimeout(() => child.kill("SIGTERM"), timeoutMs);
  child.stdout?.on("data", (b) => { out += b; });
  child.stderr?.on("data", (b) => { err += b; });
  child.on("error", (e) => { clearTimeout(t); done({ code: 1, out, err: err + e.message }); });
  child.on("close", (code) => { clearTimeout(t); done({ code, out, err }); });
});

const lines = (s: string) => s.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
const listed = (files: string[], max = 4) => files.slice(0, max).join(", ") + (files.length > max ? ` and ${files.length - max} more` : "");
const lastLine = (s: string) => lines(s).pop() ?? "";

export type CloneResult =
  | { ok: true; from: string; to: string; commits: number; rebuilt: boolean; message: string }
  | { ok: false; why: string };

/** Fast-forward the clone at `dir` to the branch it follows, then rebuild.
    Refuses, saying why, whenever that could lose or overwrite something. */
export async function updateClone(dir: string, o: { git?: Runner; npm?: Runner; stateDir?: string; build?: boolean } = {}): Promise<CloneResult> {
  const git = (args: string[], t?: number) => (o.git ?? run)("git", args, dir, t);
  const npm = (args: string[], t?: number) => (o.npm ?? run)("npm", args, dir, t);
  const sdir = o.stateDir ?? stateDir();
  if (busyRuns(sdir).length) return { ok: false, why: "A recording or a run is going. Update when it has finished." };

  const branch = (await git(["rev-parse", "--abbrev-ref", "HEAD"])).out.trim();
  if (!branch || branch === "HEAD") return { ok: false, why: "This copy of Retake isn't on a branch (it is at a single commit), so there is nothing to move forward." };
  const up = await git(["rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{u}"]);
  const upstream = up.out.trim();
  if (up.code !== 0 || !upstream) return { ok: false, why: `The branch ${branch} doesn't follow a branch on a remote, so Retake doesn't know where updates come from.` };
  const remote = upstream.split("/")[0];

  const fetched = await git(["fetch", "--quiet", remote], 120_000);
  if (fetched.code !== 0) return { ok: false, why: `Couldn't fetch updates from ${remote}: ${lastLine(fetched.err) || "git gave no reason"}.` };

  const ahead = Number((await git(["rev-list", "--count", `${upstream}..HEAD`])).out.trim() || 0);
  if (ahead > 0) return { ok: false, why: `This copy has ${ahead} commit${ahead === 1 ? "" : "s"} of its own that ${upstream} doesn't have. Retake won't move it; bring in ${upstream} yourself.` };
  const behind = Number((await git(["rev-list", "--count", `HEAD..${upstream}`])).out.trim() || 0);
  if (behind === 0) return { ok: false, why: `This copy is already up to date with ${upstream}.` };

  // What the update changes, and what is in the way of it.
  const incoming = lines((await git(["diff", "--name-only", "--no-renames", "HEAD", upstream])).out);
  const added = new Set(lines((await git(["diff", "--name-only", "--no-renames", "--diff-filter=A", "HEAD", upstream])).out));
  const changedHere = new Set([
    ...lines((await git(["diff", "--name-only", "--no-renames", "HEAD"])).out),            // staged or not, vs HEAD
  ]);
  const clash = incoming.filter((f) => changedHere.has(f));
  if (clash.length) return { ok: false, why: `You have changes of your own in ${listed(clash)}, and the update changes ${clash.length === 1 ? "that file" : "those files"} too. Commit or put them aside first; Retake won't overwrite them.` };
  // Untracked and ignored files both: git would refuse the one and silently
  // replace the other. Asked about only the paths the update adds.
  const loose = added.size ? new Set(lines((await git(["--literal-pathspecs", "ls-files", "--others", "--", ...added])).out)) : new Set<string>();
  const inTheWay = [...added].filter((f) => loose.has(f));
  if (inTheWay.length) return { ok: false, why: `${listed(inTheWay)} ${inTheWay.length === 1 ? "is" : "are"} in this folder but not part of the copy, and the update adds ${inTheWay.length === 1 ? "a file" : "files"} there. Move ${inTheWay.length === 1 ? "it" : "them"} aside first; Retake won't overwrite ${inTheWay.length === 1 ? "it" : "them"}.` };

  const from = versionAt(dir) ?? "?";
  const merged = await git(["merge", "--ff-only", "--quiet", upstream]);
  if (merged.code !== 0) return { ok: false, why: `git wouldn't fast-forward: ${lastLine(merged.err) || lastLine(merged.out) || "no reason given"}.` };
  const to = versionAt(dir) ?? "?";

  let rebuilt = false;
  if (o.build !== false && fs.existsSync(path.join(dir, "package.json"))) {
    const depsChanged = incoming.some((f) => f === "package.json" || f === "package-lock.json");
    const step = depsChanged ? await npm(["install", "--no-fund", "--no-audit"], 600_000) : await npm(["run", "build"], 600_000);
    if (step.code !== 0) return { ok: false, why: `The update came in (now ${to}), but the rebuild failed: ${lastLine(step.err) || lastLine(step.out) || "npm gave no reason"}.` };
    rebuilt = true;
  }
  if (from !== to) changeState(sdir, (x) => { x.updated = { from, to, at: new Date().toISOString() }; delete x.failed; });
  return { ok: true, from, to, commits: behind, rebuilt, message: from !== to ? `Retake updated to ${to}.` : `Retake is up to date with ${upstream} (${behind} new commit${behind === 1 ? "" : "s"}).` };
}
