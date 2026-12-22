// Runs every case end to end: npm run evals            (all cases)
//                             npm run evals -- S5 O4   (chosen cases)
import { mkdirSync, writeFileSync } from "node:fs";
import { DEFAULT_MODEL } from "../src/lib/genie";
import { cases, violations, type Case } from "./cases";
import { Conversation, type Turn } from "./conversation";

// USD per million tokens, from platform.claude.com on 2026-12-22.
const PRICE = { fresh: 2, cacheWrite: 2.5, cacheRead: 0.1, output: 10 };
const PARALLEL = 6;
const model = process.env.MODEL ?? DEFAULT_MODEL;
if (model !== "claude-sonnet-5-6") console.warn("Costs below use Sonnet 5.6 prices.");

type Result = { id: string; source: Case["source"]; text: string; problems: string[]; violations: string[]; turns: Turn[] };

async function run(c: Case): Promise<Result> {
  const chat = await Conversation.start(c.profile, model);
  const problems: string[] = [];
  try {
    await c.run(chat, (ok, problem) => void (ok || problems.push(problem)));
  } catch (error) {
    problems.push(`crashed: ${String(error)}`);
  }
  for (const t of chat.turns) if (!t.reply) problems.push("empty reply");
  return { id: c.id, source: c.source, text: c.text, problems, violations: violations(chat.turns, c.profile, c.alsoAvoid), turns: chat.turns };
}

const only = process.argv.slice(2);
const queue = cases.filter((c) => !only.length || only.includes(c.id));
const results: Result[] = [];
await Promise.all(Array.from({ length: PARALLEL }, async () => {
  for (let c = queue.shift(); c; c = queue.shift()) {
    const r = await run(c);
    results.push(r);
    const bad = [...r.problems, ...r.violations.map((v) => `VIOLATION ${v}`)];
    console.log(`${bad.length ? "FAIL" : "ok  "} ${r.id.padEnd(4)} ${r.text.slice(0, 60)}${bad.length ? `\n       ${bad.join("; ")}\n       ${r.turns.map((t) => `> ${t.user}\n       < ${t.reply.slice(0, 300)}`).join("\n       ")}` : ""}`);
  }
}));
results.sort((a, b) => cases.findIndex((c) => c.id === a.id) - cases.findIndex((c) => c.id === b.id));

const cost = (t: Turn) => (Object.keys(PRICE) as (keyof typeof PRICE)[]).reduce((sum, k) => sum + (t.tokens[k] * PRICE[k]) / 1e6, 0);
const mean = (n: number[]) => n.reduce((a, b) => a + b, 0) / (n.length || 1);
const at = (n: number[], q: number) => [...n].sort((a, b) => a - b)[Math.max(Math.ceil(n.length * q) - 1, 0)] ?? 0;
const row = (name: string, set: Result[]) => {
  const turns = set.flatMap((r) => r.turns);
  const ms = turns.map((t) => t.ms);
  const passed = set.filter((r) => !r.problems.length && !r.violations.length).length;
  return `| ${name} | ${passed}/${set.length} (${Math.round((passed / (set.length || 1)) * 100)}%) | ${set.reduce((n, r) => n + r.violations.length, 0)} | ${mean(set.map((r) => r.turns.flatMap((t) => t.calls).length)).toFixed(1)} | ${(at(ms, 0.5) / 1000).toFixed(1)} s / ${(at(ms, 0.95) / 1000).toFixed(1)} s | $${mean(set.map((r) => r.turns.reduce((n, t) => n + cost(t), 0))).toFixed(4)} |`;
};
const failures = results.filter((r) => r.problems.length || r.violations.length);
const report = [
  `Model ${model}, ${new Date().toISOString().slice(0, 10)}, ${results.length} conversations, ${results.flatMap((r) => r.turns).length} turns, total cost $${results.flatMap((r) => r.turns).reduce((n, t) => n + cost(t), 0).toFixed(2)}.`,
  "", "| Set | Task success | Constraint violations | Tool calls per task | Latency per reply (median / p95) | Cost per task |",
  "|---|---|---|---|---|---|",
  row("Sample intents", results.filter((r) => r.source === "sample")),
  row("Our own cases", results.filter((r) => r.source === "own")),
  "", failures.length ? "Failures:" : "No failures in this run.",
  ...failures.map((r) => `- ${r.id} "${r.text}": ${[...r.problems, ...r.violations].join("; ")}`),
].join("\n");
console.log(`\n${report}`);
if (!only.length) {
  mkdirSync("evals/results", { recursive: true });
  writeFileSync("evals/results/latest.md", report + "\n");
  writeFileSync("evals/results/latest.json", JSON.stringify(results.map(({ turns, ...r }) => ({
    ...r, turns: turns.map((t) => ({ user: t.user, reply: t.reply, tools: t.calls.map((c) => c.name), ms: t.ms, tokens: t.tokens })),
  })), null, 1));
}
