/**
 * `retake watch new <name> <url>`: a journey to start from, with every part a journey can use written
 * out and explained where it is used. An agent in its first session has no MCP tools and no examples; it
 * used to clone Retake's repository to learn the shape from its test fixtures.
 */
import fs from "node:fs";
import path from "node:path";

export const journeyName = (name: string) => {
  const n = name.trim().toLowerCase().replace(/\.mjs$/, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  if (!n) throw new Error(`“${name}” can't name a journey: use letters, digits and dashes, such as create-invoice`);
  return n;
};

export function skeleton(title: string, url: string): string {
  return `// ${title}: checks ${title.replace(/^./, (c) => c.toLowerCase())} from start to end.
// The line above is this test's description on its card in the Retake window: replace it with what the test
// checks, in one sentence a person reads. Run it with \`retake watch run ${journeyName(title)}\`.
// Each w.step says what the person does and what they should see; each w.result says whether they did.
// Name a step by what it does, never by a value that changes every run: "Open the new invoice", not "Open INV-1044".
// The first run that passes becomes the normal; every later run is compared with it, step by step.

export const title = ${JSON.stringify(title)};
export const url = ${JSON.stringify(url)};          // the app; signIn() and \`url\` below use it

// Does this journey create, change or delete anything? Then say so: it runs only on an app the person
// called a test space (their own words, then \`retake watch run <name> --test-space\`, or the window's question), and what it makes
// is left out of every comparison, so the rows it adds are never "changed" on the next run.
export const changesData = false;
export const makes = [];                             // e.g. ["Northwind Bakery (fictional)"]: the exact text it types

export default async function (page, w, { signIn }) {
  // Left out of the comparison (not hidden): anything that changes by itself, like a clock or an invoice number.
  await w.ignore([".timestamp"]);
  // Covered in the video and the pictures too: anything private.
  // await w.mask(["#account-email"]);

  await w.step("Open the app", "The first screen shows");
  await page.goto(url);
  // Behind a login? signIn() types the test account saved for this site. None saved: the run stops at once
  // and the window's "Sign in to …" form opens for the person. Never put a password in this file.
  // await signIn();
  await w.result(await page.isVisible("body"), "Open");
  await w.beat();                                    // a breath between steps, for the person watching

  await w.step("Do the thing", "What the person should see after it");
  // await page.click("text=New invoice");
  // await page.fill("#customer", "Northwind Bakery (fictional)");
  // await page.click("button[type=submit]");
  // const ok = await page.isVisible("text=Saved");
  // What a row or a cell says, as a person reads it: innerText keeps the gaps ("Payment  $30.00");
  // textContent runs a table's cells together ("Payment$30.00"), and a check against it fails on a working app.
  // const row = await page.innerText("#payments tr");
  await w.result(true, "What was seen");             // false, with a note, when it did not happen
}
`;
}

/** Write watch/<name>.mjs; never over one that is there. */
export function writeSkeleton(root: string, name: string, url: string): string {
  const n = journeyName(name);
  const file = path.join(root, "watch", `${n}.mjs`);
  if (fs.existsSync(file)) throw new Error(`watch/${n}.mjs is already there: change that one, or pick another name`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const title = name.trim().replace(/\.mjs$/, "").replace(/[-_]+/g, " ").replace(/^./, (c) => c.toUpperCase());
  fs.writeFileSync(file, skeleton(title, url).replace(`retake watch run ${journeyName(title)}`, `retake watch run ${n}`));
  return file;
}
