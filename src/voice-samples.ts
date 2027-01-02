/** The voice samples: one short recording of the same demo in each voice,
    played when a person picks one. They are 8.5 MB of what used to be a
    10 MB package, and most people never press one, so they are not in the
    package: the first press fetches that one sample from the website and
    keeps it in Retake's cache folder. Each file is pinned by its sha256 here,
    and a file that does not match is refused and never kept.

    A clone of the repo still has them in assets/voice-samples/ and uses those
    (same bytes, same hashes), so working on Retake needs no network. */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { RETAKE_CACHE } from "./browser-home.js";
import { PKG_ROOT } from "./paths.js";

/** Each sample's sha256: the file on the website is `<name>-<first 12 of it>.mp4`, so a changed sample is a new address. */
export const VOICE_SAMPLES = {
  edge: "bda102add95cf0fdeb3cef65e7c252cce7ea59d70a778930931823ff8f100249",
  aiden: "53846b84f56133524660626786491ca9787d1cdd45dafc9d85cca6592293f04d",
  kokoro: "3715ee2ec748cbaf93bcf87f34728d98fab5f57e2d1814b8472ccc96b46738e2",
} as const;
export type SampleName = keyof typeof VOICE_SAMPLES;
export const isSampleName = (s: string): s is SampleName => Object.hasOwn(VOICE_SAMPLES, s);

/** Where the website keeps them (site/voice-samples/, deployed with the landing page). */
export const SAMPLES_URL = "https://www.useretake.app/voice-samples/";
export const sampleFile = (name: SampleName) => `${name}-${VOICE_SAMPLES[name].slice(0, 12)}.mp4`;

/** Each sample by the name on its card. */
export const SAMPLE_NAMES: Record<SampleName, string> = { edge: "Edge", aiden: "Aiden", kokoro: "Kokoro" };

/** What the person reads when a sample cannot come, naming the voice. Plain words; the window adds Try again. */
export const sampleOffline = (voice: string) => `The ${voice} sample couldn’t load. Check the internet connection, then try again. You can still choose ${voice}.`;

/** A file that arrived but is not the one pinned here. */
export const sampleBad = (voice: string) => `The ${voice} sample didn’t arrive as it should, so it wasn’t kept. Try again. You can still choose ${voice}.`;

export class SampleError extends Error {}

export type SampleOptions = {
  /** Where fetched samples are kept. */
  dir?: string;
  /** Where they are fetched from. */
  base?: string;
  /** A folder that may already hold them under their plain names (a clone of the repo). */
  bundled?: string | null;
  fetch?: typeof fetch;
  timeoutMs?: number;
};

const sha256 = (b: Buffer | Uint8Array) => crypto.createHash("sha256").update(b).digest("hex");
const matches = (f: string, want: string) => { try { return sha256(fs.readFileSync(f)) === want; } catch { return false; } };

/** Defaults: Retake's cache folder, the website, and the repo's own copy. RETAKE_VOICE_SAMPLES_URL
    (tests, a mirror) names another place to fetch from, and then the repo's copy is not used. */
function defaults(): Required<Omit<SampleOptions, "fetch">> & { fetch: typeof fetch } {
  const url = process.env.RETAKE_VOICE_SAMPLES_URL;
  return {
    dir: path.join(RETAKE_CACHE, "voice-samples"),
    base: url || SAMPLES_URL,
    bundled: url ? null : path.join(PKG_ROOT, "assets", "voice-samples"),
    fetch: globalThis.fetch,
    timeoutMs: 30_000,
  };
}

const fetching = new Map<string, Promise<string>>();
const checkedBundled = new Map<string, boolean>();

/** The path of a sample on this computer: kept from before, the repo's copy, or fetched now
    and checked. Throws SampleError (with sampleOffline's words) when it cannot come. */
export function voiceSample(name: SampleName, options: SampleOptions = {}): Promise<string> {
  const o = { ...defaults(), ...options };
  const want = VOICE_SAMPLES[name];
  const kept = path.join(o.dir, sampleFile(name));
  // Checked when it was written, and the name carries the hash: kept is good.
  if (fs.existsSync(kept)) return Promise.resolve(kept);
  if (o.bundled) {
    const b = path.join(o.bundled, `${name}.mp4`);
    if (!checkedBundled.has(b)) checkedBundled.set(b, matches(b, want));
    if (checkedBundled.get(b)) return Promise.resolve(b);
  }
  let p = fetching.get(kept);
  if (!p) {
    p = (async () => {
      let body: Buffer;
      try {
        const r = await o.fetch(new URL(sampleFile(name), o.base.endsWith("/") ? o.base : o.base + "/"), { signal: AbortSignal.timeout(o.timeoutMs) });
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        body = Buffer.from(await r.arrayBuffer());
      } catch {
        throw new SampleError(sampleOffline(SAMPLE_NAMES[name]));
      }
      // Anything but the exact file is refused: never kept, never played.
      if (sha256(body) !== want) throw new SampleError(sampleBad(SAMPLE_NAMES[name]));
      fs.mkdirSync(o.dir, { recursive: true });
      const tmp = `${kept}.${process.pid}.part`;
      fs.writeFileSync(tmp, body);
      fs.renameSync(tmp, kept);
      return kept;
    })().finally(() => fetching.delete(kept));
    fetching.set(kept, p);
  }
  return p;
}
