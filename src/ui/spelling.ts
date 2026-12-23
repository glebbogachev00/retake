/**
 * His words in the window, with the spelling fixed and nothing else (Gleb, 23 Dec 2026: "Spelling fixed").
 * taste.md keeps them exactly as typed; this runs only when they are shown.
 *
 * It corrects only what is on the list below, each one a typo he really typed, and nothing it is unsure of:
 * a word not on the list stays as it is. It never changes a word for another, never adds or removes one
 * (a phrase fix only puts back the letter or space that slid between two words), and keeps his phrasing
 * and his punctuation.
 */

/** Typed → meant, a whole word at a time. */
export const WORDS: Record<string, string> = {
  ht: "the", confusinf: "confusing", lokm: "looks", loking: "looking",
  ypu: "you", oyu: "you", creatd: "created", opiutn: "options", htem: "them", jsut: "just", dnt: "don't", dont: "don't",
  sens: "sense", usubnel: "unusable", becua: "because", htigns: "things", whoy: "why", vidoe: "video", vieo: "video",
  resiptin: "description", clik: "click", dose: "does", priovide: "provide", maoutn: "amount", usfeul: "useful",
  infoaiton: "information", cllean: "clean", aksd: "asked", prootryeo: "prototype", miisng: "missing",
  fcuntioyy: "functionality", mroe: "more", firendlet: "friendly", anhy: "any", desing: "design", plaeast: "pleasant",
  kepe: "keep", rirction: "friction", friticeon: "friction", cna: "can", scrollabe: "scrollable", srocbal: "scrollable",
  tisefl: "itself", reiding: "reading", seisng: "design", viuslas: "visuals", porpelt: "properly", oike: "like",
  oging: "going", ajumbled: "a jumbled", i: "I",
};

/** Typed → meant, where the slip runs across a space ("o tmake" is "to make"). Each keeps the words' count. */
export const PHRASES: [RegExp, string][] = [
  [/\bgood looking on\b/gi, "good looking one"],
  [/\bi tdont\b/gi, "I don't"],
  [/\bwill se\b/gi, "will see"],
  [/\bneed o tmake\b/gi, "need to make"],
  [/\bjust ad the\b/gi, "just add the"],
  [/\bare ou\b/gi, "are you"],
  [/\bla theing\b/gi, "all the things"],
  [/\btelling bout\b/gi, "telling about"],
  [/\bthe re is\b/gi, "there is"],
  [/\bof you design\b/gi, "of your designs"],
];

const keepCase = (typed: string, meant: string) => /^[A-Z]/.test(typed) && meant !== "I" ? meant[0].toUpperCase() + meant.slice(1) : meant;

/** The same words, spelt as he meant them. */
export function fixSpelling(text: string): string {
  let out = text.replace(/[A-Za-z]+(?:'[a-z]+)?/g, (w) => {
    const m = WORDS[w.toLowerCase()];
    return m === undefined ? w : keepCase(w, m);
  });
  for (const [re, meant] of PHRASES) out = out.replace(re, (typed) => keepCase(typed, meant));
  return out;
}
