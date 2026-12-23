import type { ToolSet, UIMessage } from "ai";
import { describe, expect, it } from "vitest";
import { guardTools } from "./genie";

type Input = Record<string, unknown>;
/** Fake MCP tools that record what reached the server. */
function setup(texts: string[], total = 300, exclude: string[] = []) {
  const sent: [string, Input][] = [];
  const replies: Record<string, unknown> = {
    preview_order: { confirmation_id: "cnf_new", cart: { total } }, place_order: { status: "placed" },
    search_restaurants: { results: [] }, add_to_cart: {},
  };
  const tools = Object.fromEntries(Object.entries(replies).map(([name, structuredContent]) => [name, {
    execute: async (input: Input) => { sent.push([name, input]); return { structuredContent }; },
  }])) as unknown as ToolSet;
  const messages = texts.flatMap((text, i) => [
    ...(i ? [{ id: "a", role: "assistant", parts: [{ type: "dynamic-tool", toolName: "preview_order", toolCallId: "t", state: "output-available", input: {}, output: { confirmation_id: "cnf_shown" } }] }] : []),
    { id: "u", role: "user", parts: [{ type: "text", text }] },
  ]) as UIMessage[];
  const guarded = guardTools(tools, messages, { exclude_allergens: exclude });
  return { sent, run: (name: string, input: Input = {}) => (guarded[name].execute as (i: Input, o: unknown) => Promise<{ error?: { code: string } }>)(input, {}) };
}

describe("guardTools", () => {
  it("sends chat allergies with search, add and preview, and the model cannot remove them", async () => {
    const { sent, run } = setup(["dosa"], 300, ["nuts"]);
    for (const name of ["search_restaurants", "add_to_cart", "preview_order"]) await run(name, { exclude_allergens: ["soy"] });
    for (const [, input] of sent) expect(input.exclude_allergens).toEqual(["soy", "nuts"]);
  });
  it("places only after a plain yes, with the id the user was shown", async () => {
    const yes = setup(["dosa", "yes"]);
    await yes.run("place_order", { confirmation_id: "cnf_invented" });
    expect(yes.sent).toEqual([["place_order", { confirmation_id: "cnf_shown" }]]);
    for (const text of ["yes, I'm allergic to nuts", "ok, make it two"]) {
      const mixed = setup(["dosa", text]);
      expect((await mixed.run("place_order")).error?.code).toBe("NOT_CONFIRMED");
      expect(mixed.sent).toEqual([]);
    }
    expect((await setup(["yes"]).run("place_order")).error?.code).toBe("PREVIEW_FIRST");
  });
  it("holds the whole cart to the stated amount", async () => {
    expect((await setup(["dosa under three hundred"], 301).run("preview_order")).error?.code).toBe("OVER_STATED_LIMIT");
    expect((await setup(["dosa under 300"], 300).run("preview_order")).error).toBeUndefined();
  });
});
