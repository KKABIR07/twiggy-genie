import { describe, expect, it } from "vitest";
import { isClearYes, pendingConfirmation, statedLimits, statedMaxTotal } from "./guard";

describe("statedLimits", () => {
  it.each([
    ["no peanuts, I am vegetarian", ["peanuts"], "veg"],
    ["I'm allergic to soy and tree nuts", ["soy", "tree_nuts"], undefined],
    ["jain food, gluten free", ["gluten"], undefined],
    ["dinner without dairy or egg", ["dairy", "egg"], undefined],
    ["I have a shellfish allergy", ["shellfish"], undefined],
    ["I’m vegan", ["dairy", "egg"], "veg"],
    ["peanut mat dalna, main jain hoon", ["peanut"], "jain"],
    ["tinsaur rupiye ke andar mungafli nahi chahiye", ["peanut"], undefined],
    ["Mujhe dood se allergy hai, kuch meetha khilao", ["dairy"], undefined],
    ["bina kaju ke, moongphali nahi", ["peanut", "tree_nut"], undefined],
    ["dahi vada khilao", [], undefined],
    ["I'm not allergic to peanuts", [], undefined],
    ["egg fried rice please", [], undefined],
    ["veg biryani", [], undefined],
  ])("%s", (text, exclude_allergens, diet) => {
    expect(statedLimits([text])).toEqual({ exclude_allergens, diet });
  });
  it("remembers limits from earlier messages", () => {
    expect(statedLimits(["no nuts", "make it two"]).exclude_allergens).toEqual(["nuts"]);
  });
});

describe("statedMaxTotal", () => {
  it.each([
    ["something spicy under 300 that arrives in 30 minutes", 300],
    ["under ₹1,200", 1200],
    ["max Rs. 450 please", 450],
    ["arrive within 30 minutes", undefined],
    ["under 30 min", undefined],
    ["order 10 biryanis", undefined],
  ])("%s", (text, limit) => expect(statedMaxTotal(text)).toBe(limit));
});

describe("isClearYes", () => {
  it.each(["yes", "Yes, place the order", "ok go ahead", "haan kar do", "Haa, order kar doi.", "Yes.", "theek hai", "हाँ", "👍"])(
    "accepts %s",
    (t) => expect(isClearYes(t)).toBe(true),
  );
  it.each([
    "yes but make it two",
    "no",
    "don't place it",
    "ok wait",
    "is it spicy?",
    "make it two",
    "nahi",
    "Nahi, rukwo abhi mat bhejo.",
    "No, wait.",
    "Make it too.",
    "",
  ])("rejects %s", (t) => expect(isClearYes(t)).toBe(false));
});

describe("pendingConfirmation", () => {
  const user = { role: "user", parts: [{ type: "text" }] };
  const tool = (toolName: string, output: unknown) => ({
    role: "assistant",
    parts: [{ type: "dynamic-tool", toolName, state: "output-available", output }],
  });
  const preview = tool("preview_order", { confirmation_id: "cnf_1" });

  it("needs a user reply after the preview", () => {
    expect(pendingConfirmation([user, preview])).toBeUndefined();
    expect(pendingConfirmation([user, preview, user])).toBe("cnf_1");
  });
  it("is dropped after a cart change, an order or a failed preview", () => {
    expect(pendingConfirmation([user, preview, tool("add_to_cart", {}), user])).toBeUndefined();
    expect(
      pendingConfirmation([user, preview, user, tool("place_order", { status: "placed" }), user]),
    ).toBeUndefined();
    expect(
      pendingConfirmation([user, preview, user, tool("preview_order", { error: {} }), user]),
    ).toBeUndefined();
  });
  it("moves to the second id above 2000", () => {
    const second = tool("place_order", { confirmation_id: "cnf_2" });
    // Still the first id during that turn, so the new one cannot be used without a reply.
    expect(pendingConfirmation([user, preview, user, second])).toBe("cnf_1");
    expect(pendingConfirmation([user, preview, user, second, user])).toBe("cnf_2");
  });
});
