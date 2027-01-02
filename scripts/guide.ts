/**
 * `npm run guide`: write the one map of Retake (src/guide.ts) into llms.txt and the documents an agent reads.
 * test/guide.test.ts fails when any of them has drifted from it.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { MAP_FILES, STEPS_FILES, llmsTxt, withMap, withSteps } from "../src/guide.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const write = (f: string, s: string) => {
  const p = path.join(ROOT, f);
  if (fs.readFileSync(p, "utf8") === s) return;
  fs.writeFileSync(p, s);
  process.stdout.write(`wrote ${f}\n`);
};
write("llms.txt", llmsTxt());
for (const f of MAP_FILES) write(f, withMap(fs.readFileSync(path.join(ROOT, f), "utf8"), f));
for (const f of STEPS_FILES) write(f, withSteps(fs.readFileSync(path.join(ROOT, f), "utf8")));
