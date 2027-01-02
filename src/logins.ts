/** Saved logins: one per site, kept where the computer keeps passwords.

    A demo behind a login needs a username and a password every time its
    session runs out. Before this they lived in each workspace's `.env`, in
    plain text, typed again for every new workspace. Now a login is saved
    once per site — like a password manager — and every demo of that site,
    in any workspace, signs in with it:

      macOS   the login Keychain (`security`), one item per field
      Linux   the Secret Service (`secret-tool`), when there is one
      else    ~/.config/retake/logins.json, readable by this user only

    A manifest references a saved login as ${LOGIN_USER}, ${LOGIN_PASSWORD}
    and ${TOTP:LOGIN_TOTP} inside `auth.setup` with `secret: true`. The site
    is the demo's own URL, so the agent never names it and never sees a
    value. A `.env` value of the same name still wins, so nothing that
    worked before changes.

    Values never go on a command line (other processes can read those):
    they reach `security` and `secret-tool` on stdin. */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";

export const LOGIN_FIELDS = { LOGIN_USER: "user", LOGIN_PASSWORD: "password", LOGIN_TOTP: "totp" } as const;
export type LoginField = (typeof LOGIN_FIELDS)[keyof typeof LOGIN_FIELDS];
export type Login = Partial<Record<LoginField, string>>;
const FIELDS: LoginField[] = ["user", "password", "totp"];

/** The site a URL signs in to: its host, with the port — two local apps on
    two ports are two different logins. */
export function siteOf(url: string): string {
  try { return new URL(url).host.toLowerCase(); } catch { return url.trim().toLowerCase().replace(/^[a-z]+:\/\//, "").replace(/\/.*$/, ""); }
}

/** Several test accounts on one site: each is saved under its own name, as `<as>@<site>`
    ("staff@portal.example.com"). No name: the site's one login, as before. */
export function loginKey(site: string, as?: string | null): string {
  const n = (as ?? "").trim().toLowerCase();
  if (!n) return site;
  if (!/^[a-z0-9][a-z0-9-]{0,31}$/.test(n)) throw new Error(`“${as}” can't name a login: use letters, digits and dashes, such as staff or test-admin`);
  return `${n}@${site}`;
}

/** A site as a file name, for its saved session. */
export const siteSlug = (site: string) => site.replace(/[^a-z0-9.-]+/gi, "-");

function configDir(): string {
  if (process.platform === "win32") return path.join(process.env.APPDATA || path.join(os.homedir(), "AppData", "Roaming"), "retake");
  return path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), ".config"), "retake");
}

// ---------- where the values go ----------

export interface Store {
  readonly where: string;
  get(site: string, field: LoginField): string | undefined;
  set(site: string, field: LoginField, value: string): void;
  remove(site: string, field: LoginField): void;
}

const has = (bin: string) => spawnSync("/bin/sh", ["-c", `command -v ${bin}`], { encoding: "utf8" }).status === 0;

/** Keychain items are read back with `-w`, which prints anything outside
    plain ASCII as hex. Such values are stored base64 behind a marker. */
const B64 = "retake-b64:";
const pack = (v: string) => (/^[\x20-\x7e]*$/.test(v) ? v : B64 + Buffer.from(v, "utf8").toString("base64"));
const unpack = (v: string) => (v.startsWith(B64) ? Buffer.from(v.slice(B64.length), "base64").toString("utf8") : v);
const quote = (v: string) => `"${v.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;

const keychain: Store = {
  where: "your Mac's Keychain",
  get(site, field) {
    const r = spawnSync("security", ["find-generic-password", "-s", `retake:${site}`, "-a", field, "-w"], { encoding: "utf8" });
    return r.status === 0 ? unpack(r.stdout.replace(/\n$/, "")) : undefined;
  },
  set(site, field, value) {
    const cmd = `add-generic-password -U -s ${quote(`retake:${site}`)} -a ${quote(field)} -l ${quote(`Retake — ${site}`)} -w ${quote(pack(value))}\n`;
    const r = spawnSync("security", ["-i"], { input: cmd, encoding: "utf8" });
    if (r.status !== 0 || /error/i.test(r.stderr)) throw new Error(`the Keychain refused the ${field} for ${site}: ${r.stderr.trim() || "exit " + r.status}`);
  },
  remove(site, field) {
    spawnSync("security", ["delete-generic-password", "-s", `retake:${site}`, "-a", field], { encoding: "utf8" });
  },
};

const secretService: Store = {
  where: "this computer's keyring",
  get(site, field) {
    const r = spawnSync("secret-tool", ["lookup", "app", "retake", "site", site, "field", field], { encoding: "utf8" });
    return r.status === 0 && r.stdout ? r.stdout.replace(/\n$/, "") : undefined;
  },
  set(site, field, value) {
    const r = spawnSync("secret-tool", ["store", `--label=Retake — ${site} (${field})`, "app", "retake", "site", site, "field", field], { input: value, encoding: "utf8" });
    if (r.status !== 0) throw new Error(`the keyring refused the ${field} for ${site}: ${r.stderr.trim() || "exit " + r.status}`);
  },
  remove(site, field) {
    spawnSync("secret-tool", ["clear", "app", "retake", "site", site, "field", field], { encoding: "utf8" });
  },
};

function fileStore(file: string): Store {
  const read = (): Record<string, Login> => { try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return {}; } };
  const write = (all: Record<string, Login>) => {
    fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    fs.writeFileSync(file, JSON.stringify(all, null, 2) + "\n", { mode: 0o600 });
    try { fs.chmodSync(file, 0o600); } catch { /* windows */ }
  };
  return {
    where: `${file} (readable by you only)`,
    get: (site, field) => read()[site]?.[field],
    set(site, field, value) { const all = read(); (all[site] ??= {})[field] = value; write(all); },
    remove(site, field) {
      const all = read();
      if (!all[site]) return;
      delete all[site][field];
      if (!Object.keys(all[site]).length) delete all[site];
      write(all);
    },
  };
}

/** The keyring first; when it refuses (a Keychain prompt denied, a keyring that is locked or missing), the
    private file instead, said as such. Reads look in both, so a login saved either way is found. */
export function withFallback(primary: Store, file: Store, marker?: string): Store {
  // Once the keyring has refused on this account, logins go to the private file from then on, and every form
  // says so before anything is typed: the marker keeps that across windows and sessions.
  let fell = !!marker && fs.existsSync(marker);
  return {
    get where() { return fell ? file.where : primary.where; },
    get(site, field) { return primary.get(site, field) ?? file.get(site, field); },
    set(site, field, value) {
      if (!fell) {
        try { primary.set(site, field, value); return; } catch {
          fell = true;
          if (marker) try { fs.mkdirSync(path.dirname(marker), { recursive: true, mode: 0o700 }); fs.writeFileSync(marker, new Date().toISOString() + "\n", { mode: 0o600 }); } catch { /* said in this process only */ }
        }
      }
      file.set(site, field, value);
    },
    remove(site, field) { primary.remove(site, field); file.remove(site, field); },
  };
}

let chosen: Store | null = null;
function store(): Store {
  // RETAKE_LOGIN_FILE: a plain file instead — for tests, and for machines
  // whose keyring cannot be reached (a server, a container).
  if (process.env.RETAKE_LOGIN_FILE) return fileStore(process.env.RETAKE_LOGIN_FILE);
  if (chosen) return chosen;
  const file = fileStore(path.join(configDir(), "logins.json"));
  const marker = path.join(configDir(), "keyring-refused");
  // A Mac account with no default Keychain (a new or moved account) would ask to make one, or refuse: the file.
  if (process.platform === "darwin" && has("security") && spawnSync("security", ["default-keychain"], { encoding: "utf8", timeout: 5000 }).status === 0) chosen = withFallback(keychain, file, marker);
  else if (process.platform === "linux" && has("secret-tool") && process.env.DBUS_SESSION_BUS_ADDRESS) chosen = withFallback(secretService, file, marker);
  else chosen = file;
  return chosen;
}

/** Where a saved login is kept, as a store names it. */
export const loginStoreName = () => store().where;
/** Where a saved login is kept, in words a person reads: the Keychain or keyring by its name, the private file
    never by its path. */
export const storeWords = (where: string | null | undefined) => !where ? "this computer" : /[\/\\]/.test(where) ? "a file on this computer that only you can read" : where;
export const loginStoreWords = () => storeWords(loginStoreName());

// ---------- which sites have one (names only, never values) ----------

const indexFile = () => process.env.RETAKE_LOGIN_FILE ? process.env.RETAKE_LOGIN_FILE + ".sites" : path.join(configDir(), "login-sites.json");
type Index = Record<string, { fields: LoginField[]; saved: string }>;
function readIndex(): Index { try { return JSON.parse(fs.readFileSync(indexFile(), "utf8")); } catch { return {}; } }
function writeIndex(ix: Index) {
  fs.mkdirSync(path.dirname(indexFile()), { recursive: true, mode: 0o700 });
  fs.writeFileSync(indexFile(), JSON.stringify(ix, null, 2) + "\n", { mode: 0o600 });
}

/** The sites with a saved login, and which fields each has. */
export function listLogins(): { site: string; fields: LoginField[]; saved: string }[] {
  return Object.entries(readIndex()).map(([site, v]) => ({ site, ...v })).sort((a, b) => a.site.localeCompare(b.site));
}

// ---------- the API ----------

const cache = new Map<string, string | undefined>();

export function readLogin(site: string, field: LoginField): string | undefined {
  const key = `${site}\0${field}`;
  // Only a value is kept: a login saved since (from the window, another process) is found on the next read.
  if (cache.has(key)) return cache.get(key);
  const v = store().get(site, field);
  if (v !== undefined) cache.set(key, v);
  return v;
}

/** Save (or replace) a site's login. Blank fields are left as they were,
    except that a new username without a code drops a stale code. */
export function saveLogin(site: string, login: Login): LoginField[] {
  const saved: LoginField[] = [];
  for (const f of FIELDS) {
    const v = login[f];
    if (v === undefined || v === "") continue;
    if (/[\r\n]/.test(v)) throw new Error(`the ${f} has a line break in it — paste it again on one line`);
    store().set(site, f, f === "totp" ? v.replace(/\s+/g, "") : v);
    cache.delete(`${site}\0${f}`);
    saved.push(f);
  }
  if (!saved.length) return saved;
  const ix = readIndex();
  const fields = new Set([...(ix[site]?.fields ?? []), ...saved]);
  ix[site] = { fields: FIELDS.filter((f) => fields.has(f)), saved: new Date().toISOString() };
  writeIndex(ix);
  return saved;
}

export function forgetLogin(site: string): boolean {
  const ix = readIndex();
  const known = !!ix[site];
  for (const f of FIELDS) { store().remove(site, f); cache.delete(`${site}\0${f}`); }
  delete ix[site];
  writeIndex(ix);
  return known;
}

/** Whether a site has a username and a password saved. */
export function hasLogin(site: string): boolean {
  return !!readLogin(site, "user") && !!readLogin(site, "password");
}

/** Whether a site has a login now, read past the cache: another process (the window) may have just saved it. */
export function hasLoginNow(site: string): boolean {
  for (const f of FIELDS) cache.delete(`${site}\0${f}`);
  return hasLogin(site);
}

/** The ${…} names a saved login answers, for the agent. */
export function loginNames(site: string): string[] {
  return [`\${LOGIN_USER}`, `\${LOGIN_PASSWORD}`, ...(readLogin(site, "totp") ? [`\${TOTP:LOGIN_TOTP}`] : [])];
}
