// Holds a real conversation with Genie in the terminal.
// npx tsx --env-file=../.env scripts/chat.mts '{"diet":"veg","allergens":[],"city":"Pune"}' "message 1" "message 2"
import { Conversation } from "../evals/conversation";

const [profile, ...turns] = process.argv.slice(2);
const chat = await Conversation.start(JSON.parse(profile), process.env.MODEL);
for (const text of turns) {
  const turn = await chat.say(text);
  console.log(`\nUSER  ${text}`);
  for (const c of turn.calls) console.log(`  tool  ${c.name} ${JSON.stringify(c.input)}\n        -> ${JSON.stringify(c.output)?.slice(0, 160)}`);
  console.log(`GENIE ${turn.reply}\n  (${turn.ms} ms, ${JSON.stringify(turn.tokens)})`);
}
