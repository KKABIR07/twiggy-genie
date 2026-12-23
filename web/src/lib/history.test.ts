import type { UIMessage } from "ai";
import { expect, it } from "vitest";
import { mergeLimits, placedOrder, recentMessages, withoutUnfinished } from "./history";

type Part = UIMessage["parts"][number];
const user = (id: string, text = "hi"): UIMessage => ({ id, role: "user", parts: [{ type: "text", text }] });
const genie = (id: string, ...parts: Part[]): UIMessage => ({ id, role: "assistant", parts });
const text = (value: string): Part => ({ type: "text", text: value });
const tool = (toolName: string, state: string, output?: unknown) => ({ type: "dynamic-tool", toolName, toolCallId: toolName, state, input: {}, output }) as Part;

it("keeps the last 30 messages and starts at one from the user", () => {
  const long = Array.from({ length: 41 }, (_, i) => (i % 2 ? genie(`${i}`, text("ok")) : user(`${i}`)));
  const recent = recentMessages(long);
  expect(recent.map((m) => m.id)).toEqual(long.slice(12).map((m) => m.id));
  expect(recent[0].role).toBe("user");
  expect(recentMessages([])).toEqual([]);
});
it("drops the oldest turns when the history is too large to send", () => {
  const list = [user("a", "x".repeat(500)), genie("b", text("x".repeat(500))), user("c"), genie("d", text("ok")), user("e")];
  expect(recentMessages(list, 600).map((m) => m.id)).toEqual(["c", "d", "e"]);
  // The newest message is always sent, whatever its size.
  expect(recentMessages([user("a", "x".repeat(500))], 100)).toHaveLength(1);
});
it("drops tool calls without a result, and replies that are then empty", () => {
  const search = tool("search_restaurants", "output-available", {});
  const list = [user("a"), genie("b", search, tool("add_to_cart", "input-available"), text("so far")), user("c"), genie("d", { type: "step-start" }, tool("view_cart", "input-streaming"))];
  expect(withoutUnfinished(list)).toEqual([user("a"), genie("b", search, text("so far")), user("c")]);
  expect(recentMessages(list).at(-1)?.id).toBe("c");
});
it("returns the same list when every step finished", () => {
  const list = [user("a"), genie("b", tool("view_cart", "output-error"), text("Sorry"))];
  expect(withoutUnfinished(list)).toBe(list);
});
it("finds an order placed in a reply, but not a request for a second yes", () => {
  const order = { order_id: "o1" };
  expect(placedOrder(genie("a", tool("place_order", "output-available", { status: "placed", order })))).toEqual(order);
  expect(placedOrder(genie("a", tool("place_order", "output-available", { status: "needs_second_confirmation", order: null })))).toBeUndefined();
  expect(placedOrder(genie("a", tool("place_order", "output-available", { error: { code: "X", message: "No" } })))).toBeUndefined();
  expect(placedOrder(user("a"))).toBeUndefined();
  expect(placedOrder(undefined)).toBeUndefined();
});
it("adds limits without repeating or loosening them", () => {
  const now = mergeLimits({ exclude_allergens: ["peanuts"], diet: "veg" }, { exclude_allergens: ["peanut", "egg"], diet: "jain" });
  expect(now).toEqual({ exclude_allergens: ["egg", "peanuts"], diet: "jain" });
  expect(mergeLimits(now, { exclude_allergens: [], diet: "eggetarian" })).toEqual(now);
  expect(mergeLimits(now, { exclude_allergens: [] })).toEqual(now);
});
