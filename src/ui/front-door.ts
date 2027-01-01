/**
 * Where the window's `/` opens: the area the person started with.
 *
 * A workspace that only has demos opens on Show; one that only has Watch tests opens on Watch; one with both
 * opens on the area they used last (kept in the workspace, `.retake/last-area`); one with nothing yet opens
 * on Watch's "Add an app", the first run. Before this, `/` always opened Watch, so somebody who came to
 * record a video landed in testing.
 */
import fs from "node:fs";
import path from "node:path";
import { isDemoFile } from "../paths.js";
import { listJourneys } from "../watch/journey-store.js";

export type Area = "watch" | "show";
const lastFile = (root: string) => path.join(root, ".retake", "last-area");
const PATH: Record<Area, string> = { watch: "/watch", show: "/demos" };

const hasDemos = (root: string) => { try { return fs.readdirSync(path.join(root, "demos")).some(isDemoFile); } catch { return false; } };
const hasTests = (root: string) => { try { return listJourneys(root).length > 0; } catch { return false; } };

/** The area last opened in this workspace's window, or null. */
export function lastArea(root: string): Area | null {
  try { const a = fs.readFileSync(lastFile(root), "utf8").trim(); return a === "watch" || a === "show" ? a : null; } catch { return null; }
}

/** Kept when one of the area's pages is opened. Only ever the one word, never anything the person wrote. */
export function rememberArea(root: string, area: Area): void {
  if (lastArea(root) === area) return;
  try { fs.mkdirSync(path.dirname(lastFile(root)), { recursive: true }); fs.writeFileSync(lastFile(root), area + "\n"); } catch { /* a courtesy */ }
}

/** The path `/` sends this workspace to. */
export function frontDoor(root: string): string {
  const demos = hasDemos(root), tests = hasTests(root);
  if (demos && !tests) return PATH.show;
  if (tests && !demos) return PATH.watch;
  if (demos && tests) return PATH[lastArea(root) ?? "watch"];
  return PATH.watch;   // nothing yet: Watch's "Add an app", the first run
}

/** The area a page path belongs to, for rememberArea; null for anything that is not a page of one. */
export function areaOf(p: string): Area | null {
  if (p === "/demos") return "show";
  if (p === "/watch" || (p.startsWith("/watch/") && !/\.[a-z0-9]+$/i.test(p))) return "watch";
  return null;
}
