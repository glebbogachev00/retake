/**
 * The window's one line about Retake itself: updated, behind, couldn't
 * update, or reaching the wrong Retake. At most one at a time, the most
 * important first, each with the one button that deals with it.
 *
 *   GET  /api/update             { notice }      what to say now, or null
 *   POST /api/update { action }  { ok, message, notice }
 *        update    a global install: npm, now. A clone: a safe fast-forward and rebuild.
 *        restart   this window starts again on the new code, on the same port
 *        rename    the shell alias (or function) named retake is renamed, after a backup
 *        tools     the agents' MCP tools are pointed at this Retake
 *        skill     the agents' skill is refreshed from this Retake
 *        health    Retake fetches the browser and its video parts again, then checks again
 *   GET  /api/health             { ok, line }    the health check's verdict, for the Bug? box
 *
 * The health check is doctor's real check (src/doctor.ts): the browser opens a page and a 1-second clip is
 * recorded and encoded. The window runs it once shortly after it starts and then every few hours, never while a
 * recording or a run is going. When something is missing it is the first thing the line says; when all is well
 * nothing extra is shown.
 *
 * Nothing here runs a terminal step for the person, and nothing edits a shell
 * rc file except the rename the person pressed, after seeing the line before
 * and after.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import { PKG_ROOT, VERSION } from "../paths.js";
import { busyRuns, stateDir } from "../busy.js";
import { askRegistry, changeState, headlineFor, installGlobal, installKind, maybeCheckLater, newer, readState, runAfterUpdate, updatedLine, updatesBehind, versionAt } from "../update.js";
import { findDefinition, health, refreshSkill, reRegister, renameDefinition, type Health } from "../update-health.js";

export type Notice = {
  id: "health" | "restart" | "failed" | "behind" | "alias" | "tools" | "skill" | "updated";
  line: string;
  button?: { label: string; action: string; title?: string };
  /** A button that copies a prompt for the person's agent. */
  copy?: { label: string; text: string; title?: string };
  link?: { label: string; href: string };
  /** Shown before the button does anything: the rc line before and after. */
  confirm?: { file: string; line: number; before: string; after: string };
  closable?: boolean;
};

const WHATS_NEW = { label: "What's new", href: "/demos#whats-new" };

/**
 * May this window offer to point the agents' tools at itself? Only when it is the Retake the person runs: a released
 * install (npm), or their own checkout. Never a throwaway copy: a git worktree (its .git is a file), anything under
 * the system's temp folder, or a copy npx unpacked. Switching the agents to one of those would leave them on a
 * Retake that is gone tomorrow.
 */
export function offersSwitch(root: string, kind: { kind: string } = installKind(root)): boolean {
  if (kind.kind === "global") return true;
  if (kind.kind !== "clone") return false;
  const real = (p: string) => { try { return fs.realpathSync(p); } catch { return path.resolve(p); } };
  const r = real(root), tmp = real(os.tmpdir());
  if (r === tmp || r.startsWith(tmp + path.sep) || r.startsWith("/private/tmp/") || r.startsWith("/tmp/")) return false;
  try { return fs.statSync(path.join(root, ".git")).isDirectory(); } catch { return false; }
}
const tilde = (p: string) => (p.startsWith(os.homedir()) ? "~" + p.slice(os.homedir().length) : p);

type Checked = { check: import("../doctor.js").RealCheck | null; shell: boolean; at: number };

export function updateRoutes(deps: { quiet: () => string | null; restart: () => void; dir?: string; switchable?: boolean; health?: Health; check?: () => Promise<Checked>; fix?: (c: Checked | null) => Promise<void> }) {
  const dir = deps.dir ?? stateDir();
  const kind = installKind();
  const switchable = deps.switchable ?? offersSwitch(PKG_ROOT, kind);
  let h: Health | null = deps.health ?? null;
  let pulled = false;       // a clone was fast-forwarded by this window (its version may not have changed)
  const look = () => { health().then((x) => { h = x; }).catch(() => {}); };
  // The health check: doctor's real check, in the window's own process.
  const realCheck = deps.check ?? (async (): Promise<Checked> => {
    const { browserPart } = await import("../browser-home.js");
    const shell = !!browserPart("shell");
    const { realCheck: run } = await import("../doctor.js");
    return { check: shell ? await run() : null, shell, at: Date.now() };
  });
  let checked: Checked | null = null;
  let fixFailed = false;
  let checking: Promise<Checked | null> | null = null;
  const checkNow = () => (checking ??= (busyRuns(dir).length ? Promise.resolve(checked) : realCheck().then((c) => (checked = c)).catch(() => checked)).finally(() => { checking = null; }));
  const healthNotice = async (): Promise<Notice | null> => {
    if (!checked) return null;
    const { windowHealth } = await import("../doctor.js");
    const w = windowHealth(checked.shell, checked.check);
    if (!w) return null;
    // Fix it already tried and it is still missing: the next move is the agent's, so that is the one button.
    const copy = { label: "Ask your agent to fix it", text: w.prompt, title: "Copies a short message to paste into your coding agent" };
    return w.fixable && !fixFailed ? { id: "health", line: w.line, button: { label: "Fix it", action: "health", title: "Downloads Retake’s browser and video parts again (up to about 100 MB), then checks again" }, copy }
      : { id: "health", line: w.line, copy };
  };
  if (!process.env.NODE_TEST_CONTEXT || deps.check) {
    setTimeout(() => void checkNow(), deps.check ? 0 : 8000).unref?.();
    setInterval(() => void checkNow(), 4 * 60 * 60_000).unref();
  }
  if (!process.env.NODE_TEST_CONTEXT) {
    look();
    setInterval(look, 10 * 60_000).unref();
    // The window may be the only Retake running for days: it starts the daily check too.
    maybeCheckLater({ dir, install: kind });
    setInterval(() => maybeCheckLater({ dir, install: kind }), 6 * 60 * 60_000).unref();
  }

  async function compose(markSeen: boolean): Promise<Notice | null> {
    // Something Retake needs to record is missing: that comes first.
    const ill = await healthNotice();
    if (ill) return ill;
    const s = readState(dir);
    const disk = versionAt(PKG_ROOT) ?? VERSION;
    if (newer(disk, VERSION) || pulled) {
      return { id: "restart", line: updatedLine(disk, headlineFor(disk)), button: { label: "Restart the window", action: "restart" }, link: WHATS_NEW };
    }
    if (kind.kind === "global" && s.failed && s.failed.to === s.latest && newer(s.latest, VERSION)) {
      return { id: "failed", line: `Retake couldn't update to ${s.latest}: ${s.failed.why}.`, button: { label: "Update Retake", action: "update" } };
    }
    if (kind.kind === "clone" && newer(s.latest, VERSION)) {
      const n = updatesBehind(VERSION, s.released ?? [], s.latest!) || 1;
      return { id: "behind", line: `This Retake is ${n} update${n === 1 ? "" : "s"} behind the released version.`, button: { label: "Update", action: "update" } };
    }
    if (h && (h.shell.kind === "alias" || h.shell.kind === "function")) {
      const what = h.shell.kind === "alias" ? `an alias for “${h.shell.body}”` : "a shell function";
      const d = h.definition;
      return d
        ? { id: "alias", line: `In your shell, retake is ${what}, so typing retake never reaches Retake.`, button: { label: "Rename it", action: "rename" }, confirm: { file: tilde(d.file), line: d.line, before: d.before, after: d.after } }
        : { id: "alias", line: `In your shell, retake is ${what}, so typing retake never reaches Retake. Retake couldn't find where it is set, so it can't rename it.`, closable: true };
    }
    // A test or sample window (RETAKE_NO_UPDATE=1) runs tools and a skill the person doesn't: it never offers to
    // change the agents' setup. And the same version in another folder is no news: nothing is said.
    const testCopy = process.env.RETAKE_NO_UPDATE === "1";
    if (!testCopy && h && ((h.mcp.state === "other" && h.mcp.version !== VERSION) || h.mcp.state === "missing")) {
      // Said so a person knows what it means and what the button does; and it can be closed for good.
      const line = h.mcp.state === "other"
        ? `This window runs Retake ${VERSION}. Your agents still use ${h.mcp.version ? `Retake ${h.mcp.version}` : "another Retake"} in ${tilde(h.mcp.root)}.`
        : `Your agents' Retake is gone from where it was. This window runs Retake ${VERSION}.`;
      // A throwaway copy (a worktree, a temp folder) says the line, with Close only: no switching the agents to it.
      return switchable ? { id: "tools", line, button: { label: "Switch your agents to this one", action: "tools" }, closable: true } : { id: "tools", line, closable: true };
    }
    if (!testCopy && h && h.skill === "old") return { id: "skill", line: "Your agents' Retake skill is from an older Retake.", button: { label: "Refresh it", action: "skill" } };
    const seen = s.seen?.window;
    const say = seen ? newer(VERSION, seen) : s.updated?.to === VERSION;
    if (markSeen && seen !== VERSION) changeState(dir, (x) => { x.seen = { ...x.seen, window: VERSION }; });
    return say ? { id: "updated", line: updatedLine(VERSION, headlineFor(VERSION)), link: WHATS_NEW, closable: true } : null;
  }

  async function act(action: string): Promise<{ ok: boolean; message?: string }> {
    if (action === "health") {
      if (busyRuns(dir).length) return { ok: false, message: "A recording or a run is going. Fix it when it has finished." };
      const fix = deps.fix ?? (async (c: Checked | null) => { const { fixInWindow } = await import("../doctor.js"); await fixInWindow(c?.check ?? null); });
      try { await fix(checked); } catch { /* checked again below */ }
      await checkNow();
      const still = !!(await healthNotice());
      fixFailed = still;
      return still ? { ok: false, message: "Retake couldn’t fix it by itself. Your agent can." } : { ok: true, message: "Fixed. Ready to test and record." };
    }
    if (action === "restart") {
      const why = deps.quiet();
      if (why) return { ok: false, message: why };
      setTimeout(deps.restart, 150);
      return { ok: true, message: "Restarting…" };
    }
    if (action === "update") {
      if (busyRuns(dir).length) return { ok: false, message: "A recording or a run is going. Update when it has finished." };
      if (kind.kind === "global") {
        const latest = readState(dir).latest && newer(readState(dir).latest, VERSION) ? readState(dir).latest! : (await askRegistry())?.latest;
        if (!latest) return { ok: false, message: "Retake couldn't reach the npm registry. Check the internet connection, then try again." };
        if (!newer(latest, VERSION)) return { ok: true, message: `Retake ${VERSION} is the newest.` };
        const r = await installGlobal(kind.prefix, latest, { dir, version: VERSION });
        return r.ok ? { ok: true } : { ok: false, message: `Retake couldn't update: ${r.why}.` };
      }
      if (kind.kind === "clone") {
        const { updateClone } = await import("../update-clone.js");
        const r = await updateClone(kind.dir, { stateDir: dir });
        if (!r.ok) return { ok: false, message: r.why };
        runAfterUpdate(kind.dir);
        pulled = true;
        return { ok: true, message: r.message };
      }
      return { ok: false, message: "This Retake can't update itself from here." };
    }
    if (action === "rename") {
      const shown = h?.definition;
      const now = findDefinition().find((d) => shown && d.file === shown.file && d.line === shown.line && d.before === shown.before);
      if (!now) return { ok: false, message: "That line has changed since Retake read it, so nothing was renamed." };
      try {
        const { backup } = renameDefinition(now);
        h = h && { ...h, shell: { kind: "unknown" }, definition: null };
        look();
        return { ok: true, message: `Renamed to ${now.newName}. The old file is kept as ${tilde(backup)}. New terminal windows run Retake when you type retake.` };
      } catch (e) { return { ok: false, message: (e as Error).message }; }
    }
    if (action === "tools") {
      if (!switchable) return { ok: false, message: "This Retake is a throwaway copy, so your agents stay on theirs." };
      const r = reRegister();
      if (!r.ok) return { ok: false, message: `${r.why}.` };
      if (h) h = { ...h, mcp: { state: "same" } };
      return { ok: true, message: "Your agents' Retake tools now run this Retake. Restart your agent sessions to use them." };
    }
    if (action === "skill") {
      if (!refreshSkill()) return { ok: false, message: "This Retake has no skill to copy." };
      if (h) h = { ...h, skill: "same" };
      return { ok: true, message: "Your agents' Retake skill is this Retake's now." };
    }
    return { ok: false, message: "Unknown action." };
  }

  return {
    /** True when it answered. */
    async handleApi(req: http.IncomingMessage, res: http.ServerResponse, p: string, body: () => Promise<string>, json: (res: http.ServerResponse, code: number, v: unknown) => void): Promise<boolean> {
      if (p === "/api/health" && req.method === "GET") {
        // Asked for (the Bug? box): a check older than a few minutes is run again first.
        if (!checked || Date.now() - checked.at > 5 * 60_000) await checkNow();
        const ill = await healthNotice();
        json(res, 200, checked ? { ok: !ill, line: ill ? ill.line : "Ready to test and record.", copy: ill?.copy ?? null } : { ok: null, line: null, copy: null });
        return true;
      }
      if (p !== "/api/update") return false;
      if (req.method === "GET") { json(res, 200, { version: VERSION, notice: await compose(true) }); return true; }
      if (req.method === "POST") {
        let action = "";
        try { action = String((JSON.parse((await body()) || "{}") as { action?: string }).action ?? ""); } catch { /* empty */ }
        const r = await act(action);
        json(res, 200, { ...r, version: VERSION, notice: await compose(false) });
        return true;
      }
      return false;
    },
  };
}
