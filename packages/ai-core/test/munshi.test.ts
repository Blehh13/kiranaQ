import { describe, expect, it, vi } from "vitest";
import { askMunshi, Catalogue, GrokProvider, parseOrderWithLlm, starterEntries, toolSpecs, type AIProvider, type ExplainOut, type GenerateResult, type ToolName } from "../src";

const facts: ExplainOut = {
  found: true, tripsSaved: 1, proven: true, strategy: null,
  trips: [{ rider: "Imran", status: "assigned", costMin: 10, orders: [{ code: "KQ-101", customer: "Priya", etaMin: 4.8 }, { code: "KQ-103", customer: "Rahul", etaMin: 7 }], stops: [{ shop: "Sharma General", items: [] }, { shop: "Ganesh Fruits", items: [] }], otherRiders: [{ rider: "Suresh", busyWith: ["KQ-102"], shops: ["Lakshmi Provisions"] }], bestAlternative: null }],
};
const exec = async (t: ToolName) => t === "explain" ? facts : t === "get_shop_balance" ? { shop: "Sharma General", owes: [{ shop: "Lakshmi Provisions", paise: 5600 }], owed: [], netPaise: -5600 } : {};
const scripted = (...rs: Partial<GenerateResult>[]): AIProvider & { seen: unknown[] } => { const seen: unknown[] = []; return { name: "fake", model: "fake", seen, generate: async (r) => { seen.push(structuredClone(r)); return { text: "", toolCalls: [], usage: { inputTokens: 1, outputTokens: 1 }, ms: 1, model: "fake", ...rs.shift() }; } }; };

describe("Munshi without a model", () => {
  it("answers the Hinglish 'why' question from dispatch records", async () => {
    const r = await askMunshi({ question: "Imran ko Ganesh kyun bheja?", history: [], exec, provider: null });
    expect(r.provider).toBe("rules");
    expect(r.text).toContain("Suresh pehle se KQ-102 ke liye Lakshmi Provisions ja raha tha");
    expect(r.text).toContain("1 trip bachi");
    expect(r.trace).toMatchObject([{ tool: "explain", ok: true, input: { riderName: "Imran" } }]);
  });
  it("answers in English and Kannada too", async () => {
    expect((await askMunshi({ question: "How much do I owe?", history: [], exec, provider: null })).text).toBe("You owe: Lakshmi Provisions ₹56.");
    expect((await askMunshi({ question: "Imran avarannu yaake kalisidru anna?", history: [], exec, provider: null })).text).toContain("ulitaayithu");
  });
});
describe("Munshi with a model", () => {
  it("runs the tool loop and returns the model's words", async () => {
    const p = scripted({ toolCalls: [{ id: "1", name: "explain", arguments: '{"riderName":"Imran"}' }] }, { text: "Because." });
    const r = await askMunshi({ question: "why?", history: [], exec, provider: p });
    expect(r.text).toBe("Because."); expect(r.trace).toHaveLength(1); expect(p.seen).toHaveLength(2);
  });
  it("never executes a change; it asks a person", async () => {
    const spy = vi.fn(exec), r = await askMunshi({ question: "run it", history: [], exec: spy, provider: scripted({ toolCalls: [{ id: "1", name: "solve_dispatch", arguments: "{}" }] }, { text: "Tap confirm." }) });
    expect(spy).not.toHaveBeenCalled(); expect(r.trace[0]).toMatchObject({ needsConfirmation: true });
  });
  it("rejects invented tools, bad input and endless loops", async () => {
    const r = await askMunshi({ question: "x", history: [], exec, provider: scripted({ toolCalls: [{ id: "1", name: "run_sql", arguments: "{}" }, { id: "2", name: "parse_order", arguments: "{oops" }] }, { text: "ok" }) });
    expect(r.trace.map((t) => t.ok)).toEqual([false, false]);
    const loop = await askMunshi({ question: "x", history: [], exec, maxSteps: 3, provider: { name: "l", model: "l", generate: async () => ({ text: "", toolCalls: [{ id: "1", name: "explain", arguments: "{}" }], usage: { inputTokens: 0, outputTokens: 0 }, ms: 0, model: "l" }) } });
    expect(loop.calls).toHaveLength(3);
  });
  it("offers no tool input that could carry a price, amount, rider choice or payment result", () => expect(JSON.stringify(toolSpecs().map((t) => Object.keys((t.parameters as { properties?: object }).properties ?? {})))).not.toMatch(/price|amount|paise|riderId|paid|qty|stock/i));
});
describe("LLM order reading", () => {
  const cat = new Catalogue(starterEntries());
  it("maps model output through our own catalogue", async () => {
    const { order } = await parseOrderWithLlm("...", cat, scripted({ text: JSON.stringify({ items: [{ product: "milk", quantity: 2, unit: "packet" }, { product: "tomato", quantity: 500, unit: "g" }, { product: "gold bar", quantity: 1, unit: "unit" }] }) }));
    expect(order.lines.map((l) => [l.match?.sku, l.qtyMilli])).toEqual([["amul_taaza_500ml", 2000], ["tomato_loose", 500], [undefined, null]]);
    expect(order.needsReview).toBe(true);
  });
  it("retries once on malformed output, then gives up", async () => {
    await expect(parseOrderWithLlm("x", cat, scripted({ text: "nope" }, { text: '{"items":[]}' }))).resolves.toBeTruthy();
    await expect(parseOrderWithLlm("x", cat, scripted({ text: "nope" }, { text: "nope" }))).rejects.toThrow();
  });
});
describe("GrokProvider wire format", () => {
  const ok = { output: [{ type: "function_call", call_id: "c1", name: "explain", arguments: "{}" }, { type: "message", content: [{ type: "output_text", text: "hi" }] }], usage: { input_tokens: 5, output_tokens: 2 } };
  it("sends and reads the Responses API shape", async () => {
    const f = vi.fn(async (_u: string | URL | Request, _i?: RequestInit) => Response.json(ok)), r = await new GrokProvider({ apiKey: "k", model: "m", fetch: f as typeof fetch }).generate({ system: "s", turns: [{ role: "user", content: "q" }, { role: "tool_call", call: { id: "a", name: "explain", arguments: "{}" } }, { role: "tool_result", callId: "a", output: "{}" }], tools: toolSpecs() });
    expect(r).toMatchObject({ text: "hi", toolCalls: [{ id: "c1" }], usage: { inputTokens: 5, outputTokens: 2 } });
    expect(String(f.mock.calls[0]![0])).toBe("https://api.grok.com/v1/responses");
    const b = JSON.parse(f.mock.calls[0]![1]!.body as string);
    expect(b.store).toBe(false); expect(b.input.map((i: { type?: string; role?: string }) => i.type ?? i.role)).toEqual(["system", "user", "function_call", "function_call_output"]); expect(b.tools[0]).toMatchObject({ type: "function", parameters: { type: "object" } });
  });
  it("retries on 429, not on 400", async () => {
    let n = 0; const f = (async () => (n++ ? Response.json(ok) : new Response("slow", { status: 429 }))) as typeof fetch;
    await new GrokProvider({ apiKey: "k", model: "m", fetch: f }).generate({ system: "", turns: [] }); expect(n).toBe(2);
    let m = 0; await expect(new GrokProvider({ apiKey: "k", model: "m", fetch: (async () => { m++; return new Response("bad", { status: 400 }); }) as typeof fetch }).generate({ system: "", turns: [] })).rejects.toThrow(); expect(m).toBe(1);
  });
});
