/**
 * Before a dry run or a take touches the browser: does every ${LOGIN_*} it will type have a value?
 *
 * Without this a demo whose login was never saved typed empty values into the sign-in form, pressed
 * Sign in, and then waited out every later step's timeout on the sign-in page: minutes, fourteen
 * failures, and "Wrong email or password" as the only clue. Now it stops before the first step with one
 * line, and the window's "Sign in to <site>" form is already open for the person.
 */
import path from "node:path";
import { expandEnv, type Manifest, type Step } from "./manifest.js";
import { siteOf } from "./logins.js";
import { noLoginLine, openSignInForm } from "./window-link.js";

const LOGIN_REF = /\$\{(?:TOTP:)?(LOGIN_USER|LOGIN_PASSWORD|LOGIN_TOTP)\}/g;

/** The ${LOGIN_*} names the steps that will run reference and cannot fill: none when all have a value. */
export function missingLogins(m: Manifest, signInSkipped: boolean): string[] {
  const steps: Step[] = [...(signInSkipped ? [] : (m.auth?.setup ?? [])), ...(m.setup ?? []), ...(m.steps ?? [])];
  const names = new Set<string>();
  for (const x of JSON.stringify(steps).matchAll(LOGIN_REF)) names.add(x[1]);
  return [...names].filter((n) => { try { expandEnv(`\${${n}}`); return false; } catch { return true; } });
}

/** The workspace a demo belongs to: RETAKE_ROOT, else the folder that holds demos/. */
const workspaceOf = (manifestDir: string) => process.env.RETAKE_ROOT || (path.basename(manifestDir) === "demos" ? path.dirname(manifestDir) : process.cwd());

/** Stop before the browser when a login the demo needs is not saved: open the window's form for the
    site and throw the one line that says where it is. `site` is the demo's own address. */
export async function requireLogins(m: Manifest, manifestDir: string, url: string, signInSkipped: boolean): Promise<void> {
  if (!missingLogins(m, signInSkipped).length) return;
  const site = siteOf(url);
  const f = await openSignInForm(workspaceOf(manifestDir), url, { area: "demos", why: `The demo “${m.title ?? m.name}” starts behind the sign-in. Use a test account.` });
  throw new Error(noLoginLine(site, f.link));
}
