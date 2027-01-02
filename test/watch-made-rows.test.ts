/** A journey that makes a row every run: the rows it says it makes are left out of the comparison, in
    its own words however they are quoted, so a list that only grew by them (from "No invoices yet." to a
    table, "1 invoice" to "2 invoices", "INV-1001 created" to "INV-1002 created") is not a change. A real change on the same page still is. */
import "../src/browser-home.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { compareSnapshots, countsOnly, madeExplains, type Picture, type Snapshot } from "../src/watch/compare.js";
import { journeyMeta, markSpace } from "../src/watch/spaces.js";
import { runJourney } from "../src/watch/journeys.js";

test("makes is read in any quotes JavaScript allows", () => {
  assert.deepEqual(journeyMeta(`export const makes = ['Northwind Bakery (fictional)'];`).makes, ["Northwind Bakery (fictional)"]);
  assert.deepEqual(journeyMeta(`export const makes = ["Test entry", 'It\\'s mine', \`Plain\`];`).makes, ["Test entry", "It's mine", "Plain"]);
  assert.deepEqual(journeyMeta("export const makes = [`Row ${n}`];").makes, [], "a value built at run time is the run's to know");
});

test("a list that only grew by the rows a journey makes is explained; anything else is not", () => {
  assert.ok(countsOnly({ added: ["2 invoices"], removed: ["1 invoice"] }), "a count and its plural");
  assert.ok(madeExplains({ added: [], removed: ["No invoices yet."] }, { before: 0, after: 1 }));
  assert.ok(madeExplains({ added: ["No invoices yet."], removed: [] }, { before: 1, after: 0 }), "the app restarted with no data");
  assert.ok(madeExplains({ added: ["2 invoices"], removed: ["1 invoice"] }, { before: 1, after: 2 }));
  assert.equal(madeExplains({ added: [], removed: ["No invoices yet."] }, { before: 1, after: 1 }), false, "the same number of rows: a real change");
  assert.equal(madeExplains({ added: ["Server error"], removed: ["No invoices yet."] }, { before: 0, after: 1 }), false);
});

test("on an app whose tests add data, a number that climbs with it is left out of the words and the picture", () => {
  const pic = (v: number): Picture => { const p = { width: 200, height: 100, data: new Uint8Array(200 * 100 * 4).fill(255) }; for (let y = 10; y < 40; y++) for (let x = 20; x < 120; x++) { const o = (y * 200 + x) * 4; p.data[o] = p.data[o + 1] = p.data[o + 2] = (x * v) % 2 ? 0 : 255; } return p; };
  const snap = (text: string, over: Partial<Snapshot> = {}): Snapshot => ({ n: 1, scenario: null, intent: "Create an invoice", result: "pass", url: "", text: [text, "New invoice"], shot: "s.png", masks: [], width: 200, height: 100, t: 0, tEnd: 1,
    items: [{ box: { x: 0.1, y: 0.1, width: 0.5, height: 0.3 } }, { box: { x: 0.1, y: 0.6, width: 0.3, height: 0.1 } }], ...over });
  const pics = new Map([["before", pic(1)], ["after", pic(2)]]);
  const load = (_: Snapshot, side: "before" | "after") => pics.get(side)!;
  const before = snap("Invoice INV-1001 created."), after = snap("Invoice INV-1002 created.");
  assert.deepEqual(compareSnapshots([{ ...before, made: 0 }], [{ ...after, made: 0 }], load), [], "a data app, no row of its own on this screen: the climbing number is not a change");
  const plain = compareSnapshots([before], [after], load);
  assert.deepEqual(plain[0]?.kinds, ["text", "picture"], "an app with no data tests: it still is");
});

/** A small invoicing page: an empty state, then a table of invoices and a count. */
function app() {
  const rows: string[] = [];
  let banner = "";
  const page = (body: string) => `<!doctype html><html><head><meta charset="utf-8"><title>Ledger</title><style>body{font:16px system-ui;margin:40px}td,th{padding:6px 12px}</style></head><body><h1>Invoices</h1>${banner}${body}</body></html>`;
  const server = http.createServer((req, res) => {
    const u = new URL(req.url ?? "/", "http://x");
    res.setHeader("content-type", "text/html; charset=utf-8");
    // Each invoice's own page, headed with its number.
    const one = /^\/invoice\/(INV-\d+)$/.exec(u.pathname);
    if (one && rows.includes(one[1])) return res.end(page(`<h2>Invoice ${one[1]}</h2><p>Northwind Bakery (fictional)</p><p>$100.00 outstanding</p>`));
    if (u.pathname === "/new" && req.method === "POST") { rows.push(`INV-${1001 + rows.length}`); res.writeHead(303, { location: `/?created=${String(rows.length).repeat(4)}-${rows.at(-1)}` }); return res.end(); }
    // The number climbs every run: "Invoice INV-1002 created." where the last run said INV-1001.
    const notice = u.searchParams.get("created") ? `<h2 class="notice" style="font-size:44px">Invoice ${u.searchParams.get("created")} created.</h2>` : "";
    const list = rows.length
      ? `<p class="count">${rows.length} invoice${rows.length === 1 ? "" : "s"}</p><table><thead><tr><th>#</th><th>Customer</th><th>Amount</th></tr></thead><tbody>${rows.map((r) => `<tr><td>${r}</td><td>Northwind Bakery (fictional)</td><td>$100.00</td></tr>`).join("")}</tbody></table>`
      : `<p class="empty">No invoices yet.</p>`;
    res.end(page(`${notice}<form method="post" action="/new"><button id="new">New invoice</button></form>${list}`));
  });
  return new Promise<{ url: string; rows: string[]; setBanner: (b: string) => void; close: () => void }>((ok) => server.listen(0, "127.0.0.1", () =>
    ok({ url: `http://127.0.0.1:${(server.address() as { port: number }).port}`, rows, setBanner: (b) => { banner = b; }, close: () => server.close() })));
}

const JOURNEY = (url: string) => `
export const url = ${JSON.stringify(url)};
export const changesData = true;
export const makes = ['Northwind Bakery (fictional)'];
export default async function (page, w) {
  await w.step("Open the invoices", "The list opens");
  await page.goto(url);
  await w.result(await page.isVisible("#new"), "Open");
  await w.step("Create an invoice", "It is listed");
  await page.click("#new");
  await page.waitForSelector("tbody tr");
  await w.result(true, "Listed");
}
`;

test("a journey that makes one row per run, run twice: the second run is not changed; a real change still is", { timeout: 240_000 }, async () => {
  const s = await app();
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "retake-made-"));
  fs.mkdirSync(path.join(root, "watch"));
  const file = path.join(root, "watch", "invoice.mjs");
  fs.writeFileSync(file, JOURNEY(s.url));
  markSpace(root, s.url, true);
  const go = () => runJourney({ root, name: "invoice", file, out: path.join(root, "outputs"), ui: false });
  try {
    const first = await go();
    assert.equal(first.status, "unchanged", first.error ?? "");
    assert.equal(first.firstRun, true);
    const second = await go();
    assert.equal(s.rows.length, 2, "two rows were really made");
    assert.equal(second.status, "unchanged", JSON.stringify(second.changes));
    const third = await go();
    assert.equal(third.status, "unchanged", JSON.stringify(third.changes));
    s.setBanner(`<p class="banner">Payments are paused</p>`);
    const real = await go();
    assert.equal(real.status, "changed", "a line the app really added is still a change");
    assert.ok(real.changes.some((c) => c.text?.added.includes("Payments are paused")), JSON.stringify(real.changes));
  } finally {
    s.close();
    fs.rmSync(root, { recursive: true, force: true });
  }
});

/** The journey names its steps with the invoice it just made: a new number in two step names every run. */
const NAMED = (url: string) => `
export const url = ${JSON.stringify(url)};
export const changesData = true;
export const makes = ['Northwind Bakery (fictional)'];
export default async function (page, w) {
  await w.step("Open the invoices", "The list opens");
  await page.goto(url);
  await w.result(await page.isVisible("#new"), "Open");
  await w.step("Create an invoice", "It is listed");
  await page.click("#new");
  await page.waitForSelector("tbody tr");
  const number = (await page.textContent("tbody tr:last-child td")).trim();
  await w.result(true, "Listed");
  await w.step("Open invoice " + number, "Its page shows " + number);
  await page.goto(url + "/invoice/" + number);
  await w.result(await page.isVisible("text=Invoice " + number), "Opened");
}
`;

test("a journey whose step names hold the new invoice number, run and run again: unchanged", { timeout: 240_000 }, async () => {
  const s = await app();
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "retake-named-"));
  fs.mkdirSync(path.join(root, "watch"));
  const file = path.join(root, "watch", "invoice.mjs");
  fs.writeFileSync(file, NAMED(s.url));
  markSpace(root, s.url, true);
  const go = () => runJourney({ root, name: "invoice", file, out: path.join(root, "outputs"), ui: false });
  try {
    const first = await go();
    assert.equal(first.status, "unchanged", first.error ?? "");
    const second = await go();
    assert.deepEqual(s.rows, ["INV-1001", "INV-1002"], "each run made its own invoice");
    assert.equal(second.status, "unchanged", JSON.stringify(second.changes));
  } finally {
    s.close();
    fs.rmSync(root, { recursive: true, force: true });
  }
});
