/** Which test Try it yourself offers next, read off the workspace: the project's
    run order (see run.ts), passing over what Try cannot run here. */
import fs from "node:fs";
import path from "node:path";
import { journeysDir, journeyStates, listJourneys } from "./journey-store.js";
import { listProjects, projectOfJourney } from "./projects.js";
import { declaredChapters, nextTryName, runOrder, type RunRow } from "./run.js";
import { gate, journeyMeta } from "./spaces.js";

export type NextTry = {
  /** The project the test is in, by name: "That was the last test in <project>." */
  project: string | null;
  next: { name: string; file: string; title: string; onlyWhenAsked: boolean } | null;
};

/** The project's journeys as the run shows them: titles as the window shows them, and the order they play in. */
export function projectRun(root: string, projectId: string | null, journeys: string[]): { rows: RunRow[]; order: string[] } {
  const files = new Map(listJourneys(root).map((j) => [j.name, j.file]));
  const rows: RunRow[] = journeyStates(root).filter((j) => journeys.includes(j.name)).map((j) => {
    let title = j.title;
    if (title === j.name) { try { title = journeyMeta(fs.readFileSync(files.get(j.name)!, "utf8")).title ?? title; } catch { /* the name */ } }
    return { name: j.name, title, status: j.status, at: j.at };
  });
  const declared = projectId && fs.existsSync(path.join(journeysDir(root), projectId)) ? declaredChapters(root, projectId) : null;
  return { rows, order: runOrder(rows, declared) };
}

export function nextToTry(root: string, name: string): NextTry {
  const project = projectOfJourney(listProjects(root), name);
  if (!project) return { project: null, next: null };
  const files = new Map(listJourneys(root).map((j) => [j.name, j.file]));
  const { rows, order } = projectRun(root, project.id, project.journeys);
  const n = nextTryName(order, name, rows, (x) => { const file = files.get(x); return !!file && gate(root, { name: x, file }).run; });
  if (!n) return { project: project.name, next: null };
  const file = files.get(n)!;
  let onlyWhenAsked = false;
  try { onlyWhenAsked = journeyMeta(fs.readFileSync(file, "utf8")).onlyWhenAsked; } catch { /* reads as an ordinary test */ }
  return { project: project.name, next: { name: n, file, title: rows.find((r) => r.name === n)?.title ?? n, onlyWhenAsked } };
}
