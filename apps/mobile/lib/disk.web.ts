/* Browser preview of the app, for looking at screens during development. It is not a supported way to run KiranaQ: no Keystore, no nearby radio. */
import type { Records, Write } from "./records";
export const readNow = (k: string) => localStorage.getItem(k);
export const secrets = { get: async (k: string) => localStorage.getItem(k), set: async (k: string, v: string | null) => { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } };
const P = "kqr\n";
export async function openRecords(): Promise<Records> {
  const keys = () => Object.keys(localStorage).filter((k) => k.startsWith(P)), read = (k: string) => JSON.parse(localStorage.getItem(k)!) as { seq: number; body: unknown }; let seq = keys().reduce((m, k) => Math.max(m, read(k).seq), 0);
  return {
    get: async (kind, id) => { const k = `${P}${kind}\n${id}`; return (localStorage.getItem(k) ? read(k).body : null) as never; },
    all: async (kind) => keys().filter((k) => k.startsWith(`${P}${kind}\n`)).map((k) => ({ id: k.slice(P.length + kind.length + 1), ...read(k) })).sort((a, b) => a.seq - b.seq).map(({ id, body }) => ({ id, body: body as never })),
    write: async (ops: Write[]) => { for (const o of ops) { const k = `${P}${o.kind}\n${o.id}`; if (o.body === null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify({ seq: localStorage.getItem(k) ? read(k).seq : ++seq, body: o.body })); } },
    wipe: async (p = "") => keys().filter((k) => k.startsWith(P + p)).forEach((k) => localStorage.removeItem(k)),
  };
}
