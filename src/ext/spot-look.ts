/**
 * The model's look at a Watch step's screenshot, for what Watch spots in the interface.
 *
 * The same closed checklist the demo sweep uses (clipped, overlap, contrast…),
 * the same judge, the same rule that an answer about a picture is remembered
 * against the picture's bytes. Two things are added, because a finding here
 * must carry its proof: the judge quotes the words nearest the problem (Watch
 * then finds them on that screen and boxes them, or drops the finding), and
 * may give a box of its own for what has no words (a broken image).
 *
 * Only a surface (the CLI, the MCP server) hands this to Watch; the Watch
 * core never calls a model.
 */
import { LOOK_FOR } from "./sweep.js";
import { askAsync, pickJudge, readJson } from "./judge.js";
import { memo } from "./memo.js";
import type { Look, Looker } from "../watch/spotted.js";

const PROMPT = [
  "Look at this one screenshot of a web app and inspect it as a whole, the way a person would who had never seen this app.",
  "",
  "Check for these and nothing else:",
  ...LOOK_FOR.map((l) => `  ${l}`),
  "",
  "Answer with one line of JSON and nothing else:",
  '{"findings":[{"kind":"OVERLAP","what":"<what you can see, naming the actual text or element>","where":"<roughly where>","quote":"<the exact words on screen nearest the problem, copied character for character, or empty>","box":{"x":0.1,"y":0.2,"width":0.3,"height":0.05}}]}',
  "",
  "`box` is where the problem is, as shares of the screenshot's width and height (0 to 1); leave it out if unsure.",
  "One thing in these frames is NOT part of the app: a drawn mouse cursor, and a soft ring around it at a click. Never report them.",
  "Black boxes are masks Retake drew over secrets on purpose: never report them.",
  "",
  "Rules. Report only what is visible in THIS image. Quote real words you can see. A clean frame is the expected answer for a healthy app: return {\"findings\":[]} and do not manufacture something to say. Do not comment on taste, wording, colour choices, spacing you merely dislike, or what the app ought to do differently. At most five findings.",
].join("\n");

type Raw = { findings: { kind?: unknown; what?: unknown; where?: unknown; quote?: unknown; box?: unknown }[] };
const isRaw = (v: unknown): v is Raw => !!v && typeof v === "object" && Array.isArray((v as Raw).findings);

/** The checklist line a kind came from: the rule a finding cites. */
const ruleFor = (kind: string) => LOOK_FOR.find((l) => l.startsWith(kind.toUpperCase())) ?? LOOK_FOR.find((l) => l.split(" — ")[0] === kind.toUpperCase()) ?? kind;

/** A looker when a judge is set up, or null with the reason. */
export function spotLooker(): { looker: Looker | null; why?: string } {
  const { provider, name, why } = pickJudge();
  if (!provider) return { looker: null, why };
  return {
    looker: {
      name,
      async look(shot, ctx) {
        const known = memo<Look[]>(ctx.dir);
        const seen = known.recall(shot, PROMPT);
        if (seen) return seen;
        const raw = readJson(await askAsync(provider, PROMPT, [shot], 120_000), isRaw);
        if (!raw) throw new Error("no usable answer from the judge");
        const looks: Look[] = raw.findings.slice(0, 5).filter((f) => f && f.what).map((f) => {
          const kind = String(f.kind ?? "").slice(0, 20).toUpperCase();
          const b = f.box as Look["box"] | undefined;
          return { kind, what: String(f.what), ...(f.where ? { where: String(f.where) } : {}), ...(f.quote ? { quote: String(f.quote).slice(0, 200) } : {}), ...(b && typeof b === "object" ? { box: b } : {}), rule: ruleFor(kind) };
        });
        known.remember(shot, PROMPT, looks);
        known.flush();
        return looks;
      },
    },
  };
}
