import { describe, expect, it } from "vitest";
import { isClearYes, joinLimits, pendingConfirmation, statedLimits, statedMaxTotal } from "./guard";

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
    ["भाई कुछ तीखा खिलाओ तीन सौ रूपये के अदर मूँगपली नहीं चाहिए", ["peanut"], undefined],
    ["मुझे दूध से एलर्जी है कुछ मीठा खिलाओ", ["dairy"], undefined],
    ["बिना अंडे के, और मैं शाकाहारी हूँ", ["egg"], "veg"],
    ["मुझे झींगा नहीं चाहिए", ["shellfish"], undefined],
    ["দুধে আমার অ্যালার্জি আছে", ["dairy"], undefined],
    ["চিনাবাদাম ছাড়া কিছু দাও", ["peanut"], undefined],
    ["বাদাম চলবে না, আমি নিরামিষ খাই", ["nuts"], "veg"],
    ["ডিম না, চিংড়ি না", ["egg", "shellfish"], undefined],
    ["একটা ডিমের বিরিয়ানি দাও", [], undefined],
    ["एक अंडा बिरयानी दो", [], undefined],
    ["I'm not allergic to peanuts", [], undefined],
    ["मुझे मूंगफली और दूध से एलर्जी है", ["dairy", "peanut"], undefined],
    ["मुझे दूध और अंडे से एलर्जी है", ["dairy", "egg"], undefined],
    ["काजू, मूंगफली नहीं चाहिए", ["peanut", "tree_nut"], undefined],
    ["मूंगफली बिल्कुल नहीं", ["peanut"], undefined],
    ["আমার চিনাবাদাম আর দুধে অ্যালার্জি আছে", ["dairy", "peanut"], undefined],
    ["বাদাম দিও না", ["nuts"], undefined],
    ["dim khai na", ["egg"], undefined],
    ["badam chara dao", ["nuts"], undefined],
    ["I'm lactose intolerant", ["lactose"], undefined],
    ["gluten intolerant, something light", ["gluten"], undefined],
    ["I have allergies: peanuts, milk", ["milk", "peanuts"], undefined],
    ["Allergy: soy", ["soy"], undefined],
    ["allergic to all nuts", ["nuts"], undefined],
    ["allergic to paneer", ["paneer"], undefined],
    ["no paneer today", [], undefined],
    ["no onion, garlic, or peanuts", ["peanuts"], undefined],
    ["no onion, egg biryani please", [], undefined],
    ["no added nuts", ["nuts"], undefined],
    ["I do not eat eggs", ["eggs"], undefined],
    ["nothing with nuts", ["nuts"], undefined],
    ["skip the nuts", ["nuts"], undefined],
    ["peanut na ho", ["peanut"], undefined],
    ["peanut wala nahi", ["peanut"], undefined],
    ["peanut aur doodh se allergy hai", ["dairy", "peanut"], undefined],
    ["yes, I'm allergic to nuts", ["nuts"], undefined],
    ["I don't have a peanut allergy", [], undefined],
    ["no nut allergy", [], undefined],
    ["no nuts allergy", ["nuts"], undefined],
    ["I'm no longer allergic to peanuts", [], undefined],
    ["I'm not allergic to nuts but allergic to milk", ["milk"], undefined],
    ["mujhe peanut se allergy nahi hai", [], undefined],
    ["मुझे मूंगफली से एलर्जी नहीं है", [], undefined],
    ["আমার বাদামে অ্যালার্জি নেই", [], undefined],
    ["আমি নিরামিষ খাই না", [], undefined],
    ["veg only please", [], "veg"],
    ["non-veg only", [], undefined],
    ["hum jain hain", [], "jain"],
    ["main shakahari hoon", [], "veg"],
    ["ami niramish khai", [], "veg"],
    ["egg fried rice please", [], undefined],
    ["veg biryani", [], undefined],
  ])("%s", (text, exclude_allergens, diet) => {
    expect(statedLimits([text])).toEqual({ exclude_allergens, diet });
  });
  it("joins two sets and keeps the stricter diet", () => {
    expect(joinLimits({ exclude_allergens: ["soy"], diet: "jain" }, { exclude_allergens: ["egg", "soy"], diet: "veg" }))
      .toEqual({ exclude_allergens: ["egg", "soy"], diet: "jain" });
    expect(joinLimits({ exclude_allergens: [] }, { exclude_allergens: [], diet: "veg" }).diet).toBe("veg");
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
    ["तीन सौ रूपये के अंदर कुछ तीखा", 300],
    ["कुछ मीठा डेढ़ सौ रुपये के अंदर", 150],
    ["ढाई सौ से कम", 250],
    ["५०० रुपये तक", 500],
    ["তিনশো টাকার মধ্যে ঝাল কিছু", 300],
    ["আড়াইশো টাকার কম", 250],
    ["২০০ টাকার মধ্যে", 200],
    ["300 ke andar", 300],
    ["तीस मिनट के अंदर", undefined],
    ["arrive within 30 minutes", undefined],
    ["under 30 min", undefined],
    ["order 10 biryanis", undefined],
    ["under 1k", 1000],
    ["under 1.5k", 1500],
    ["under three hundred", 300],
    ["less than a hundred and fifty rupees", 150],
    ["under fifteen hundred", 1500],
    ["बारह सौ के अंदर", 1200],
    ["एक हज़ार दो सौ के अंदर", 1200],
    ["পনেরো শো টাকার মধ্যে", 1500],
    ["teen sau ke andar", 300],
    ["300 tak", 300],
    ["300 max", 300],
    ["no more than 300", 300],
    ["budget: 500", 500],
    ["मेरा बजट 500 है", 500],
    ["under 300, no peanuts, 30 minutes", 300],
    ["not under 300", undefined],
    ["at most 2 dishes", undefined],
    ["under 40 people", undefined],
    ["do it", undefined],
  ])("%s", (text, limit) => expect(statedMaxTotal(text)).toBe(limit));
});

describe("isClearYes", () => {
  it.each(["yes", "Yes, place the order", "ok go ahead", "haan kar do", "Haa, order kar doi.", "Yes.", "theek hai", "हा ऑर्डर कर दो", "जी हाँ", "ठीक है कर दो", "हाँ", "হ্যাঁ, অর্ডার করে দাও", "ঠিক আছে", "হ্যাঁ", "thik ache kore dao", "👍", "👍🏽", "y", "yess", "go for it", "done", "alright", "ha", "चलेगा", "অর্ডার দাও", "Yes, no changes", "haan aur kuch nahi", "হ্যাঁ, আর কিছু না", "yes please", "That\u2019s fine, go ahead", "ok, thank you", "I confirm the order"])(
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
    "नहीं रुको अभी मत भेजो",
    "हाँ लेकिन दो कर दो",
    "क्या यह तीखा है",
    "না, এখন না",
    "দাঁড়াও",
    "হ্যাঁ কিন্তু দুটো করে দাও",
    "এটা কি ঝাল?",
    "মশলা ডোসা দাও",
    "Nahi, rukwo abhi mat bhejo.",
    "No, wait.",
    "Make it too.",
    "",
    "yes, I'm allergic to nuts",
    "ok, make it two",
    "yes, make it 2 plates",
    "हाँ दो कर दो",
    "দুটো করে দাও",
    "haan do kar do",
    "ok less spicy",
    "do it with extra cheese",
    "yes with paneer",
    "I didn't say yes",
    "I can't confirm",
    "never confirm",
    "haan ruko",
    "हाँ एक मिनट",
    "band kar do",
    "yes, tomorrow",
    "ok let me think",
    "ok bye",
    "yes if it is under 300",
    "yes unless it has nuts",
    "ok show me something else",
    "confirm the address first",
    "is it ok",
    "order",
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
