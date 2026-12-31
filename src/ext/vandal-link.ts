/**
 * Paste a link, and Vandal goes: the sketch of Vandal for an app nobody has written tests for yet.
 *
 * One address in. Vandal's rule is kept as it is, with nothing to override it: an app on this computer just
 * runs; anywhere else it asks the one question Watch already asks, about that app, and without a yes it never
 * opens it. Then:
 *
 *   - an app the workspace already watches, with tests Vandal can bend: Vandal goes on that project;
 *   - an app it doesn't: Retake looks around it (follows links, never presses), writes the tests that type
 *     and press (each runs once first, and only a passing one is kept), then Vandal goes on those.
 *
 * The run itself and its receipt are Vandal's own screen (/watch/vandal): this only gets it there. What the
 * second path is doing is kept in one small file (outputs/vandal/.link.json) for the window to read.
 */
import fs from "node:fs";
import path from "node:path";
import { journeysDir } from "../watch/journey-store.js";
import { listProjects, projectFolder, projectForSite } from "../watch/projects.js";
import { hostName, isLocalHost, isTestSpace, markSpace, originOf, spaceAnswer } from "../watch/spaces.js";
import { readJson, writeJson } from "../watch/session.js";
import { canBend, letLoose, type LooseOptions } from "./vandal.js";

/** What happens to a pasted address, decided before anything opens it. */
export type LinkDecision =
  | { kind: "bad"; why: string }
  /** Not on this computer and nobody has said it is a test copy: the one question. */
  | { kind: "ask"; origin: string; host: string; question: string; why: string }
  /** The person said no: Vandal leaves it alone. */
  | { kind: "no"; origin: string; host: string; line: string }
  /** Tests Vandal can bend are already here. */
  | { kind: "go"; origin: string; host: string; project: string; name: string }
  /** No tests yet: look around and write them first. */
  | { kind: "write"; origin: string; host: string };

/** The question, about the app by its address, and why it is asked, each in one plain sentence. */
export const linkQuestion = (host: string) => `Is ${host} a test copy you own?`;
export const linkWhy = "Vandal presses twice, reloads and types nonsense like a careless person, so it never touches a live site, where real people’s data lives.";

/** The app's own name from its page title, for a project on this computer, never "127.0.0.1:4482": "capture." is Capture. */
export const appName = (title: string) => {
  const t = title.split(/\s[|–—·:-]\s/)[0].trim().replace(/[.!…]+$/, "").slice(0, 40);
  return t ? t[0].toUpperCase() + t.slice(1) : null;
};

const LOCAL = (origin: string) => { try { return isLocalHost(new URL(origin).hostname); } catch { return false; } };

/**
 * Where a pasted address goes. `answer` is the person's own answer to the question, when they gave one:
 * a yes is kept exactly as Watch keeps it (watch/.spaces.json), a no too, so it is asked once per app.
 */
export function decideLink(root: string, raw: string, answer?: boolean): LinkDecision {
  const origin = originOf(String(raw ?? "").trim());
  if (!origin) return { kind: "bad", why: "That isn’t an address. Paste the link the app opens at." };
  const host = hostName(origin);
  if (!LOCAL(origin) && !isTestSpace(root, origin)) {
    if (answer === true) markSpace(root, origin, true);
    else if (answer === false || spaceAnswer(root, origin) === false) {
      if (answer === false) markSpace(root, origin, false);
      return { kind: "no", origin, host, line: `Then Vandal leaves ${host} alone.` };
    } else return { kind: "ask", origin, host, question: linkQuestion(host), why: linkWhy };
  }
  const { existing } = projectForSite(root, origin);
  if (existing && canBend(root, existing.id)) return { kind: "go", origin, host, project: existing.id, name: existing.name };
  return { kind: "write", origin, host };
}

// ---------- the second path, in its own process: look, write, then let loose ----------

export type LinkState = { origin: string; host: string; at: string;
  phase: "looking" | "writing" | "going" | "nothing" | "failed";
  /** What it is doing, in one line, while it does it; or why it stopped. */
  line: string;
  project?: string };

export const linkFile = (outRoot: string) => path.join(outRoot, "vandal", ".link.json");
export const readLink = (outRoot: string) => readJson<LinkState | null>(linkFile(outRoot), null);
const writeLink = (outRoot: string, s: Omit<LinkState, "at">) => { fs.mkdirSync(path.dirname(linkFile(outRoot)), { recursive: true }); writeJson(linkFile(outRoot), { ...s, at: new Date().toISOString() }); };

/** The address has no tests Vandal can bend: Retake looks around it, writes the ones that type and press, and
    Vandal goes on them. Refuses, as decideLink does, anything not local and not a test space. */
export async function writeThenLoose(o: Omit<LooseOptions, "project"> & { url: string }): Promise<LinkState> {
  const d = decideLink(o.root, o.url);
  const say = (s: Omit<LinkState, "at">) => { writeLink(o.outRoot, s); o.log?.(s.line); return { ...s, at: new Date().toISOString() }; };
  if (d.kind === "bad") return say({ origin: "", host: "", phase: "failed", line: d.why });
  if (d.kind === "ask" || d.kind === "no") return say({ origin: d.origin, host: d.host, phase: "failed", line: `${d.host} is not on this computer and not marked as a test copy.` });
  if (d.kind === "go") {
    say({ origin: d.origin, host: d.host, phase: "going", line: `Vandal is loose in ${d.name}.`, project: d.project });
    await letLoose({ ...o, project: d.project });
    return readLink(o.outRoot)!;
  }
  const { origin, host } = d;
  say({ origin, host, phase: "looking", line: `Looking around ${host} for things to type into and press` });
  const { suggest, addJourneys } = await import("../watch/suggest.js");
  let s, title = "";
  try { const r = await suggest(o.root, origin, { log: (l) => o.log?.(`  ${l}`) }); s = r.suggestion; title = r.exploration.pages[0]?.title ?? ""; }
  catch (e) { return say({ origin, host, phase: "failed", line: `${host} didn’t open: ${(e as Error).message.split("\n")[0]}` }); }
  // Only what Vandal can bend: a test that types into a field and presses what sends it.
  const pick = s.proposals.map((p, i) => (p.steps.some((x) => x.do === "fill") && p.steps.some((x) => x.do === "click") ? i + 1 : 0)).filter(Boolean).slice(0, 4);
  if (!pick.length) return say({ origin, host, phase: "nothing", line: `Nothing on ${host} that takes typing, as far as Retake can see from its pages.` });
  // On this computer it is a test copy by Vandal's rule; Watch is told the same, so the tests may run there.
  if (LOCAL(origin) && !isTestSpace(o.root, origin)) markSpace(o.root, origin, true);
  say({ origin, host, phase: "writing", line: `Writing ${pick.length === 1 ? "a test" : `${pick.length} tests`} for ${host}, each tried once first` });
  const w = projectForSite(o.root, origin, appName(title));
  const target = w.existing ?? w.fresh;
  const folder = projectFolder(o.root, target, !w.existing);
  const added = await addJourneys({ root: o.root, out: o.outRoot, suggestion: s, pick, folder, log: (l) => o.log?.(`  ${l}`) });
  const project = listProjects(o.root).find((p) => p.id === (folder ?? target.id))?.id;
  if (!added.some((r) => r.added) || !project || !canBend(o.root, project)) {
    const why = added.find((r) => !r.added && r.why)?.why;
    // A new project folder that nothing was added to is not left behind.
    if (!w.existing && folder) {
      const dir = path.join(journeysDir(o.root), folder);
      try { if (fs.readdirSync(dir).every((f) => f === "project.json")) fs.rmSync(dir, { recursive: true }); } catch { /* gone already */ }
    }
    o.log?.(why ? `  ${why}` : "");
    return say({ origin, host, phase: "nothing", line: `The ${pick.length === 1 ? "test" : `${pick.length} tests`} Retake wrote from its pages didn’t work the normal way, so there is nothing to bend.` });
  }
  say({ origin, host, phase: "going", line: `Vandal is loose in ${target.name}.`, project });
  await letLoose({ ...o, project });
  return readLink(o.outRoot)!;
}
