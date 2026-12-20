import { AppError } from "@kiranaq/shared";

export interface ToolSpec { name: string; description: string; parameters: Record<string, unknown> }
export interface ToolCall { id: string; name: string; arguments: string }
export type Turn = { role: "user" | "assistant"; content: string } | { role: "tool_call"; call: ToolCall } | { role: "tool_result"; callId: string; output: string };
export interface GenerateRequest { system: string; turns: Turn[]; tools?: ToolSpec[]; schema?: { name: string; schema: Record<string, unknown> }; maxOutputTokens?: number }
export interface GenerateResult { text: string; toolCalls: ToolCall[]; usage: { inputTokens: number; outputTokens: number }; ms: number; model: string }

/** Every model sits behind this. Business logic never knows which provider answered. */
export interface AIProvider { readonly name: string; readonly model: string; generate(req: GenerateRequest): Promise<GenerateResult> }

/** On-device inference, for the mobile app. No model is chosen or bundled; an adapter registers one at runtime. */
export interface LocalInferenceProvider extends AIProvider { isReady(): Promise<boolean>; load(): Promise<void>; unload(): Promise<void> }
export interface SpeechProvider { readonly name: string; readonly offline: boolean; transcribe(audio: { uri?: string; blob?: Blob; lang?: string }): Promise<{ text: string; lang?: string; confidence?: number; ms: number }> }

export interface GrokOptions { apiKey: string; model: string; baseUrl?: string; timeoutMs?: number; maxRetries?: number; fetch?: typeof fetch }

/** xAI Grok through the Responses API. Server-side only: the key must never reach a browser or the mobile app. */
export class GrokProvider implements AIProvider {
  readonly name = "grok";
  readonly model: string;
  private o: Required<Omit<GrokOptions, "model">>;
  constructor(opts: GrokOptions) {
    if (typeof window !== "undefined") throw new Error("GrokProvider must only run on the server");
    this.model = opts.model;
    this.o = { apiKey: opts.apiKey, baseUrl: (opts.baseUrl ?? "https://api.grok.com/v1").replace(/\/$/, ""), timeoutMs: opts.timeoutMs ?? 30_000, maxRetries: opts.maxRetries ?? 2, fetch: opts.fetch ?? fetch };
  }
  async generate(req: GenerateRequest): Promise<GenerateResult> {
    const t0 = performance.now();
    const body = JSON.stringify({
      model: this.model, store: false, max_output_tokens: req.maxOutputTokens ?? 1200,
      input: [{ role: "system", content: req.system }, ...req.turns.map((t) =>
        t.role === "tool_call" ? { type: "function_call", call_id: t.call.id, name: t.call.name, arguments: t.call.arguments }
          : t.role === "tool_result" ? { type: "function_call_output", call_id: t.callId, output: t.output }
            : { role: t.role, content: t.content })],
      ...(req.tools?.length ? { tools: req.tools.map((t) => ({ type: "function", ...t })), tool_choice: "auto" } : {}),
      ...(req.schema ? { text: { format: { type: "json_schema", name: req.schema.name, schema: req.schema.schema } } } : {}),
    });
    const data = await this.post(body);
    const out = (data.output ?? []) as { type: string; call_id?: string; name?: string; arguments?: string; content?: { type: string; text?: string }[] }[];
    const text = out.filter((o) => o.type === "message").flatMap((o) => o.content ?? []).map((c) => c.text ?? "").join("").trim();
    const u = (data.usage ?? {}) as Record<string, number>;
    return {
      text, toolCalls: out.filter((o) => o.type === "function_call").map((o) => ({ id: o.call_id!, name: o.name!, arguments: o.arguments ?? "{}" })),
      usage: { inputTokens: u.input_tokens ?? u.prompt_tokens ?? 0, outputTokens: u.output_tokens ?? u.completion_tokens ?? 0 }, ms: performance.now() - t0, model: this.model,
    };
  }
  private async post(body: string): Promise<Record<string, unknown>> {
    for (let attempt = 0; ; attempt++) {
      let status = 0, message = "";
      try {
        const r = await this.o.fetch(`${this.o.baseUrl}/responses`, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${this.o.apiKey}` }, body, signal: AbortSignal.timeout(this.o.timeoutMs) });
        if (r.ok) return (await r.json()) as Record<string, unknown>;
        status = r.status; message = (await r.text()).slice(0, 300);
      } catch (e) { message = e instanceof Error ? e.message : String(e); }
      const retryable = status === 0 || status === 429 || status >= 500;
      if (!retryable || attempt >= this.o.maxRetries) throw new AppError("upstream", "The AI service did not answer. Please try again.", { status, message });
      await new Promise((r) => setTimeout(r, 400 * 2 ** attempt + Math.random() * 200));
    }
  }
}
