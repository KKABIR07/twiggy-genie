import { readUIMessageStream, toUIMessageStream, type UIMessage } from "ai";
import { backend, backendJson } from "../src/lib/backend";
import { runGenie } from "../src/lib/genie";
import type { Cart, Order } from "../src/lib/types";

export type ToolCall = { name: string; input: unknown; output: unknown };
export type Turn = {
  user: string; reply: string; calls: ToolCall[]; ms: number;
  tokens: { fresh: number; cacheRead: number; cacheWrite: number; output: number };
  /** State in the backend after the turn. */
  cart: Cart; orders: Order[];
};

/** One user talking to the real agent over the real MCP server. */
export class Conversation {
  readonly turns: Turn[] = [];
  private messages: UIMessage[] = [];
  private constructor(private token: string, private model?: string) {}

  static async start(profile: object, model?: string) {
    const res = await backend("/api/eval/token", undefined, { method: "POST", body: JSON.stringify(profile) });
    if (!res.ok) throw new Error(`eval token: ${res.status}`);
    return new Conversation(((await res.json()) as { token: string }).token, model);
  }

  /** `spoken` is how a message from the microphone is answered: short, in the language that was heard. */
  async say(user: string, spoken = false): Promise<Turn> {
    this.messages.push({ id: `u${this.turns.length}`, role: "user", parts: [{ type: "text", text: user }] });
    const started = performance.now();
    const result = await runGenie({
      token: this.token, messages: this.messages, model: this.model, spoken,
      apiKey: process.env.DEV_ANTHROPIC_API_KEY, abortSignal: AbortSignal.timeout(90_000),
    });
    let answer: UIMessage | undefined;
    const stream = toUIMessageStream({ stream: result.stream, sendReasoning: false, onError: (e) => `ERROR ${String(e)}` });
    for await (const message of readUIMessageStream({ stream })) answer = message;
    if (!answer) throw new Error("no reply");
    const ms = Math.round(performance.now() - started);
    this.messages.push(answer);
    const usage = await result.totalUsage;
    const details = usage.inputTokenDetails;
    const [cart, orders] = await Promise.all([
      backendJson<Cart>("/api/cart", this.token), backendJson<Order[]>("/api/orders", this.token),
    ]);
    const turn: Turn = {
      user, ms, cart, orders,
      reply: answer.parts.map((p) => (p.type === "text" ? p.text : "")).join(" ").trim(),
      calls: answer.parts.flatMap((p) => p.type === "dynamic-tool" ? [{ name: p.toolName, input: p.input, output: "output" in p ? p.output : undefined }] : []),
      tokens: {
        cacheRead: details?.cacheReadTokens ?? 0, cacheWrite: details?.cacheWriteTokens ?? 0,
        fresh: (usage.inputTokens ?? 0) - (details?.cacheReadTokens ?? 0) - (details?.cacheWriteTokens ?? 0),
        output: usage.outputTokens ?? 0,
      },
    };
    this.turns.push(turn);
    return turn;
  }
}
