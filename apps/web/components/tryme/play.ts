import type { Act, Find } from "./script";

const shown = (e: Element) => e.getClientRects().length > 0;
export function find(root: ParentNode, f: Find): HTMLElement | null {
  if (typeof f === "string") return [...root.querySelectorAll<HTMLElement>(f)].find(shown) ?? null;
  const [sel, words, inside] = f, hits = [...root.querySelectorAll<HTMLElement>(sel)].filter((e) => e.textContent?.includes(words) && shown(e)), hit = hits.find((e) => !hits.some((o) => o !== e && e.contains(o))) ?? null;
  return inside && hit ? hit.querySelector<HTMLElement>(inside) : hit;
}
const rest = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** Waits for something to be on screen and ready to press. Gives up quietly, because a tour should go on. */
async function ready(root: ParentNode, f: Find, alive: () => boolean) {
  for (let i = 0; i < 80 && alive(); i++) { const e = find(root, f); if (e && !(e as HTMLButtonElement).disabled) return e; await rest(40); }
  return null;
}
/** Uses the screen the way a person would. `quick` skips the typing, for going back and for people who prefer less motion. */
export async function play(root: ParentNode, acts: readonly Act[], quick: boolean, alive: () => boolean) {
  for (const a of acts) {
    const e = await ready(root, "click" in a ? a.click : a.type, alive); if (!e || !alive()) return;
    if ("click" in a) { e.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0 })); e.click(); await rest(0); continue; }
    const set = Object.getOwnPropertyDescriptor(e instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype, "value")!.set!; // React listens to the native setter
    for (let n = quick ? a.text.length : 1; n <= a.text.length; n++) { if (!alive()) return; set.call(e, a.text.slice(0, n)); e.dispatchEvent(new Event("input", { bubbles: true })); if (!quick) await rest(22); }
  }
}
