/** Nearby links carry at most 32 KB at a time, so longer messages travel in numbered pieces. */
const CHUNK = 9000; // characters. Even at three bytes each this fits.
export function split(text: string, id: string): string[] {
  const parts: string[] = [];
  for (let i = 0; i < text.length;) { let end = Math.min(text.length, i + CHUNK); const c = text.charCodeAt(end - 1); if (end < text.length && c >= 0xd800 && c <= 0xdbff) end--; parts.push(text.slice(i, end)); i = end; }
  return parts.length < 2 ? [`0${text}`] : parts.map((p, i) => `1${id}/${i}/${parts.length}/${p}`);
}
export class Joiner {
  private open = new Map<string, (string | undefined)[]>();
  /** Returns the whole message once its last piece is in. */
  add(link: string, frame: string): string | null {
    if (frame[0] === "0") return frame.slice(1);
    const m = /^1(\w+)\/(\d+)\/(\d+)\//.exec(frame); if (!m) return null; const key = `${link}|${m[1]}`, i = Number(m[2]), n = Number(m[3]); if (n > 200 || i >= n) return null;
    const a = this.open.get(key) ?? Array<string | undefined>(n).fill(undefined); if (a.length !== n) return null; a[i] = frame.slice(m[0].length); this.open.set(key, a);
    if (this.open.size > 40) this.open.delete(this.open.keys().next().value!);
    if (a.some((x) => x === undefined)) return null; this.open.delete(key); return a.join("");
  }
  drop(link: string) { for (const k of [...this.open.keys()]) if (k.startsWith(`${link}|`)) this.open.delete(k); }
}
