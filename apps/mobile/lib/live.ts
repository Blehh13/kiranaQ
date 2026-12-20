import { fetch as streamFetch } from "expo/fetch";
/** The server's event stream. It carries only "something changed", and the app then fetches what it may see. */
export function live(url: string, token: string, onEvent: () => void): () => void {
  let stopped = false, ac = new AbortController(), wait = 1000;
  void (async () => {
    while (!stopped) {
      try {
        ac = new AbortController(); const r = await streamFetch(url, { headers: { authorization: `Bearer ${token}`, accept: "text/event-stream" }, signal: ac.signal }); if (!r.ok || !r.body) throw new Error(String(r.status)); onEvent(); // something may have happened while the line was down
        const rd = r.body.getReader(), dec = new TextDecoder(); wait = 1000; let tail = "";
        for (;;) { const { done, value } = await rd.read(); if (done || stopped) break; tail += dec.decode(value, { stream: true }); const at = tail.lastIndexOf("\n\n"); if (at >= 0) { if (/^data: /m.test(tail.slice(0, at))) onEvent(); tail = tail.slice(at + 2); } }
      } catch { /* tried again below */ }
      if (!stopped) await new Promise((r) => setTimeout(r, wait)); wait = Math.min(wait * 2, 30_000);
    }
  })();
  return () => { stopped = true; ac.abort(); };
}
