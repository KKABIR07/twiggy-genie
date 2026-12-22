// Holds a real conversation with Genie in the terminal.
// npx tsx --env-file=../.env scripts/chat.mts '{"diet":"veg","allergens":[],"city":"Pune"}' "message 1" "message 2"
import { readUIMessageStream, toUIMessageStream, type UIMessage } from "ai";
import { backend } from "../src/lib/backend";
import { runGenie } from "../src/lib/genie";

const [profile, ...turns] = process.argv.slice(2);
const res = await backend("/api/eval/token", undefined, { method: "POST", body: profile });
const { token } = (await res.json()) as { token: string };
const messages: UIMessage[] = [];

for (const [i, text] of turns.entries()) {
  console.log(`\nUSER  ${text}`);
  messages.push({ id: `u${i}`, role: "user", parts: [{ type: "text", text }] });
  const started = Date.now();
  const result = await runGenie({
    token,
    messages,
    model: process.env.MODEL,
    apiKey: process.env.DEV_ANTHROPIC_API_KEY,
  });
  let reply: UIMessage | undefined;
  for await (const m of readUIMessageStream({ stream: toUIMessageStream({ stream: result.stream }) })) {
    reply = m;
  }
  if (!reply) throw new Error("no reply");
  messages.push(reply);
  for (const part of reply.parts) {
    if (part.type === "dynamic-tool") {
      const out = JSON.stringify(part.state === "output-available" ? part.output : part);
      console.log(`  tool  ${part.toolName} ${JSON.stringify(part.input)}\n        -> ${out.slice(0, 160)}`);
    } else if (part.type === "text") console.log(`GENIE ${part.text}`);
  }
  const u = await result.totalUsage;
  console.log(`  (${Date.now() - started} ms, in ${u.inputTokens}, cached ${u.inputTokenDetails?.cacheReadTokens}, out ${u.outputTokens})`);
}
