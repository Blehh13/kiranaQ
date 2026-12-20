import { isLoose, MILLI, toMilli, type Lang, type Unit } from "@kiranaq/shared";
import { CONJUNCTIONS, FILLERS, HINDI_WORDS, KANNADA_WORDS, NUMBERS, UNIT_WORDS, type UnitWord } from "./lexicon";

export interface CatalogueEntry { productId: string; sku: string; name: string; brand?: string | null; size?: string | null; unit: Unit; aliases: string[] }
export interface Match { productId: string; sku: string; name: string; score: number }
export interface ParsedLine {
  text: string; quantity: number; unit: Unit | null; qtyMilli: number | null;
  match: Match | null; alternatives: Match[]; confidence: number;
  /** Why a person should look at this line, if they should. */
  review: "unknown_product" | "ambiguous_product" | "quantity_unclear" | "unit_mismatch" | null;
}
export interface ParsedOrder { lang: Lang; lines: ParsedLine[]; confidence: number; needsReview: boolean; parser: "rules" | "llm"; ms: number }

/** Below this a line is shown to a person before it can become an order. */
export const CONFIDENCE_GATE = 0.72;

const DIGITS: Record<string, string> = { "०": "0", "१": "1", "२": "2", "३": "3", "४": "4", "५": "5", "६": "6", "७": "7", "८": "8", "९": "9", "೦": "0", "೧": "1", "೨": "2", "೩": "3", "೪": "4", "೫": "5", "೬": "6", "೭": "7", "೮": "8", "೯": "9", "½": " 0.5 ", "¼": " 0.25 ", "¾": " 0.75 " };
export const normalise = (s: string) =>
  s.normalize("NFC").toLowerCase().replace(/[०-९೦-೯½¼¾]/g, (c) => DIGITS[c]!).replace(/[’'`"“”]/g, "").replace(/(\d)\s*[x×*](?=\s|$)/g, "$1 ").replace(/(^|\s)[x×*]\s*(\d)/g, " $2");

export function detectLang(text: string): Lang {
  const deva = /[\u0900-\u097f]/.test(text), knda = /[\u0c80-\u0cff]/.test(text), words = text.toLowerCase().match(/[a-z]+/g) ?? [];
  const hi = words.filter((w) => HINDI_WORDS.has(w)).length, kn = words.filter((w) => KANNADA_WORDS.has(w)).length;
  if (deva && knda) return "mixed";
  if (deva) return words.length > 2 ? "hi-en" : "hi";
  if (knda) return words.length > 2 ? "kn-en" : "kn";
  if (hi && kn && Math.min(hi, kn) > 1) return "mixed";
  if (hi > kn) return "hi-en";
  if (kn) return "kn-en";
  return "en";
}

/** Folds common romanised spelling differences together: tamaatar, tamater and tamatar all meet. */
const fold = (w: string) => /^[a-z]+$/.test(w) ? w.replace(/(.)\1+/g, "$1").replace(/ph/g, "f").replace(/w/g, "v").replace(/z/g, "j").replace(/q/g, "k").replace(/ck/g, "k").replace(/y$/g, "i").replace(/(?<=.{3})(es|s)$/, "") : w;
const compact = (s: string) => s.split(/\s+/).map(fold).join("");

function grams(s: string): Map<string, number> {
  const p = `^${s}$`, m = new Map<string, number>();
  for (let i = 0; i < p.length - 1; i++) { const g = p.slice(i, i + 2); m.set(g, (m.get(g) ?? 0) + 1); }
  return m;
}
function dice(a: string, b: string): number {
  if (a === b) return 1;
  if (a.length < 2 || b.length < 2) return 0;
  const A = grams(a), B = grams(b);
  let hit = 0;
  for (const [g, n] of A) hit += Math.min(n, B.get(g) ?? 0);
  return (2 * hit) / (a.length + b.length + 2);
}

interface IndexedForm { entry: CatalogueEntry; tokens: string[]; joined: string; primary: boolean }
export class Catalogue {
  private forms: IndexedForm[] = [];
  readonly entries: CatalogueEntry[];
  constructor(entries: CatalogueEntry[]) {
    this.entries = entries;
    for (const e of entries) {
      const own = [e.name, ...e.aliases], branded = e.brand ? own.filter((n) => !normalise(n).includes(normalise(e.brand!))).map((n) => `${e.brand} ${n}`) : []; // "Amul doodh", for a product people call doodh
      const names = new Set([e.name, [e.name, e.size].filter(Boolean).join(" "), ...e.aliases, ...branded].map((n) => normalise(n).replace(/[^\p{L}\p{M}\p{N}. ]+/gu, " ").replace(/\s+/g, " ").trim()).filter(Boolean));
      let first = true;
      for (const n of names) { this.forms.push({ entry: e, tokens: n.split(" ").map(fold), joined: compact(n), primary: first }); first = false; }
    }
  }
  match(phrase: string, limit = 4): Match[] {
    const toks = phrase.replace(/[^\p{L}\p{M}\p{N}. ]+/gu, " ").split(" ").filter(Boolean).map(fold), joined = toks.join("");
    if (!joined) return [];
    const best = new Map<string, Match>();
    for (const f of this.forms) {
      let score: number;
      if (f.joined === joined) score = 1;
      else {
        // How well each side's words are explained by the other, allowing for spelling.
        const near = (w: string, list: string[]) => list.reduce((b, x) => Math.max(b, x === w ? 1 : dice(w, x) * 0.95), 0);
        const said = toks.reduce((s, w) => s + near(w, f.tokens), 0) / toks.length, form = f.tokens.reduce((s, w) => s + near(w, toks), 0) / f.tokens.length;
        score = Math.max(0.68 * said + 0.28 * form, 0.97 * dice(joined, f.joined));
      }
      const cur = best.get(f.entry.productId);
      if (!cur || score > cur.score) best.set(f.entry.productId, { productId: f.entry.productId, sku: f.entry.sku, name: f.entry.name, score });
    }
    return [...best.values()].sort((a, b) => b.score - a.score).slice(0, limit);
  }
}

interface Tok { raw: string; num?: number; unit?: UnitWord; sep?: boolean; filler?: boolean }
function tokenise(text: string): Tok[] {
  const spaced = normalise(text).replace(/(\d)\s*-\s*(pack|pk)\b/g, "$1-pack").replace(/(\d)(?=[a-z\u0900-\u0dff])(?!-)/g, "$1 ").replace(/([a-z\u0900-\u0dff])(?=\d)/g, "$1 ").replace(/(\d),(\d{3})\b/g, "$1$2");
  const out: Tok[] = [];
  for (const raw of spaced.match(/\d+-pack|\d+\/\d+|\d+(?:\.\d+)?|[\p{L}\p{M}]+(?:[-.][\p{L}\p{M}]+)*|[,;\n&+।]|\.(?=\s|$)/gu) ?? []) {
    if (/^[,;\n&+।.]$/.test(raw)) out.push({ raw, sep: true });
    else if (/^\d+\/\d+$/.test(raw)) { const [a, b] = raw.split("/").map(Number); out.push({ raw, num: a! / (b || 1) }); }
    else if (/^\d+(\.\d+)?$/.test(raw)) out.push({ raw, num: Number(raw) });
    else {
      for (const w of raw.includes("-") && !/^\d/.test(raw) ? raw.split("-") : [raw]) {
        if (CONJUNCTIONS.has(w)) out.push({ raw: w, sep: true });
        else if (NUMBERS.has(w)) out.push({ raw: w, num: NUMBERS.get(w)! });
        else if (UNIT_WORDS.has(w)) out.push({ raw: w, unit: UNIT_WORDS.get(w)! });
        else out.push({ raw: w, filler: FILLERS.has(w) });
      }
    }
  }
  // "pav" is a bread roll as well as a quarter. After a whole number, or on its own, with no product following, it is the roll.
  return out.map((t, i) => {
    if (!/^(pav|pao|पाव)$/.test(t.raw) || t.num === undefined) return t;
    const prev = out[i - 1], next = out[i + 1], ends = !next || next.sep || next.num !== undefined || next.filler;
    return ends && (!prev || prev.sep || (prev.num !== undefined && Number.isInteger(prev.num))) ? { raw: t.raw } : t;
  });
}

interface Chunk { qty: number | null; unit: UnitWord | null; words: string[]; size: string | null }

/** Splits tokens into items. A new quantity after a product name starts a new item, so commas are optional. */
function chunk(toks: Tok[], known: (phrase: string) => boolean): Chunk[] {
  const out: Chunk[] = [];
  let c: Chunk = { qty: null, unit: null, words: [], size: null };
  const push = () => { if (c.words.length) out.push(c); c = { qty: null, unit: null, words: [], size: null }; };
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i]!, next = toks[i + 1];
    if (t.sep) { if (c.words.length) push(); continue; }
    if (t.num !== undefined) {
      // "bhej do" / "de do": "do" is the verb "give", not the number two, when nothing follows it or it follows a verb.
      if (t.raw === "do" || t.raw === "दो") {
        const rest = toks.slice(i + 1).some((x) => !x.sep && !x.filler), verb = /^(bhej|de|kar|dila|bhijwa|daal|dal|laga|भेज|दे|कर)$/.test(toks[i - 1]?.raw ?? "");
        if (verb || !rest) { if (verb && c.words.length) push(); continue; }
      }
      const sized = next?.unit && next.unit.unit !== "count";
      if (c.words.length && sized) {
        // "tomato 500 g" is a quantity; "butter 100 g" after "1" is a pack size.
        if (c.qty === null) { c.qty = t.num * next!.unit!.factor; c.unit = { unit: next!.unit!.unit, factor: 1 }; c.size = `${t.raw} ${next!.raw}`; i++; push(); continue; }
        const follows = toks[i + 2];
        if (!follows || follows.sep || follows.num !== undefined || follows.filler || !known(follows.raw)) { c.size = `${t.raw} ${next!.raw}`; i++; continue; }
        push();
      } else if (c.words.length) {
        const follows = toks.slice(i + 1).find((x) => !x.filler);
        if (c.qty === null && (!follows || follows.sep || follows.unit)) { c.qty = t.num; if (next?.unit) { c.unit = next.unit; i++; } push(); continue; }
        push();
      } else if (c.qty !== null && !sized) { // "ek dozen", "2 half kg"
        c.qty *= t.num; continue;
      }
      c.qty = t.num;
      if (next?.unit) { c.unit = next.unit; c.qty *= next.unit.factor; i++; }
      continue;
    }
    // "Parle G": a lone g after a name is part of the name, because grams always follow a number.
    if (t.unit && t.raw === "g" && c.words.length) { c.words.push(t.raw); continue; }
    if (t.unit) { if (c.words.length && c.qty === null) c.unit = t.unit; else if (c.qty !== null && !c.unit) { c.unit = t.unit; c.qty *= t.unit.factor; } continue; }
    if (!t.filler) c.words.push(t.raw);
  }
  push();
  return out;
}

/** Deterministic parse: numbers, units, aliases and spelling. It works offline and needs no model. */
export function parseOrder(text: string, cat: Catalogue): ParsedOrder {
  const t0 = performance.now(), toks = tokenise(text.slice(0, 2000)), lines: ParsedLine[] = [];
  for (const c of chunk(toks, (w) => (cat.match(w, 1)[0]?.score ?? 0) > 0.8)) lines.push(...resolve(c, cat));
  const merged: ParsedLine[] = [];
  for (const l of lines) {
    const same = l.match && merged.find((m) => m.match?.productId === l.match!.productId);
    if (same && same.qtyMilli !== null && l.qtyMilli !== null) { same.qtyMilli += l.qtyMilli; same.quantity += l.quantity; same.text += ` + ${l.text}`; same.confidence = Math.min(same.confidence, l.confidence); same.review ??= l.review; } else merged.push(l);
  }
  const confidence = merged.length ? Math.min(...merged.map((l) => l.confidence)) : 0;
  return { lang: detectLang(text), lines: merged, confidence, needsReview: !merged.length || merged.some((l) => l.review !== null), parser: "rules", ms: performance.now() - t0 };
}

function resolve(c: Chunk, cat: Catalogue): ParsedLine[] {
  const phrase = c.words.join(" "), whole = cat.match(c.size ? `${phrase} ${c.size}` : phrase), plain = c.size ? cat.match(phrase) : whole;
  const found = (whole[0]?.score ?? 0) >= (plain[0]?.score ?? 0) ? whole : plain;
  // "milk bread eggs" with no separators: try reading it as several products.
  if ((found[0]?.score ?? 0) < CONFIDENCE_GATE && c.words.length > 1) {
    for (let k = 1; k < c.words.length; k++) {
      const a = cat.match(c.words.slice(0, k).join(" "), 1)[0], b = cat.match(c.words.slice(k).join(" "), 1)[0];
      if (a && b && a.score > 0.9 && b.score > 0.9 && a.productId !== b.productId) return [...resolve({ ...c, words: c.words.slice(0, k), size: null }, cat), ...resolve({ qty: null, unit: null, words: c.words.slice(k), size: c.size }, cat)];
    }
  }
  return [buildLine(phrase, c.qty, c.unit, found, cat, c.size)];
}

/** Turns a matched phrase into a line, applying the quantity rules shared by the parser and the LLM path. */
export function buildLine(text: string, qty: number | null, unit: UnitWord | null, found: Match[], cat: Catalogue, size: string | null = null): ParsedLine {
  const top = found[0], second = found[1], entry = top && cat.entries.find((e) => e.productId === top.productId);
  const alternatives = found.slice(1).filter((m) => m.score > 0.45);
  if (!top || !entry || top.score < 0.55) return { text, quantity: qty ?? 1, unit: null, qtyMilli: null, match: null, alternatives: found.filter((m) => m.score > 0.35), confidence: top?.score ?? 0, review: "unknown_product" };
  let confidence = top.score, review: ParsedLine["review"] = null, q = qty ?? 1;
  const loose = isLoose(entry.unit), measured = unit && unit.unit !== "count";
  if (measured && !loose) {
    // "Amul butter 100 g": the weight names the pack, so it is one pack. A different weight needs a person.
    const want = sizeKey(size ?? `${q * 1000} ${unit.unit === "kg" ? "g" : "ml"}`);
    if (entry.size && sizeKey(entry.size) === want) q = 1; else { q = 1; review = "unit_mismatch"; confidence = Math.min(confidence, 0.6); }
  } else if (measured && unit.unit !== entry.unit) { review = "unit_mismatch"; confidence = Math.min(confidence, 0.5); }
  else if (loose && !measured && qty !== null && qty > 5 && Number.isInteger(qty)) { review = "quantity_unclear"; confidence = Math.min(confidence, 0.6); }
  if (!loose && !Number.isInteger(q)) { review = "quantity_unclear"; confidence = Math.min(confidence, 0.5); }
  if (q <= 0 || q > 200) { review = "quantity_unclear"; confidence = Math.min(confidence, 0.3); }
  if (top.score < CONFIDENCE_GATE) review ??= "unknown_product";
  else if (second && top.score < 1 && top.score - second.score < 0.04) { review ??= "ambiguous_product"; confidence = Math.min(confidence, 0.7); }
  return { text, quantity: q, unit: entry.unit, qtyMilli: Math.max(1, loose ? toMilli(q) : Math.round(q) * MILLI), match: top, alternatives, confidence, review };
}
const sizeKey = (s: string) => {
  const m = normalise(s).match(/([\d.]+)\s*(kg|g|gm|l|ml|litre|ltr)/);
  if (!m) return s;
  const n = Number(m[1]);
  return m[2] === "kg" ? `${n * 1000}g` : m[2] === "l" || m[2] === "litre" || m[2] === "ltr" ? `${n * 1000}ml` : `${n}${m[2] === "gm" ? "g" : m[2]}`;
};
