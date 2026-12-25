import { expect, test, type Locator, type Page } from "@playwright/test";

// These run without a backend or a model: every /api call is answered inside the browser.
// Reduced motion leaves out the 3D scene, which test browsers draw slowly without a graphics card.
test.use({ contextOptions: { reducedMotion: "reduce" } });

type Chunk = Record<string, unknown> & { type: string };
type ChatBody = { messages: { role: string; parts: { type: string; text?: string; state?: string }[] }[]; limits: { exclude_allergens: string[]; diet?: string }; spoken: boolean; language: string };
type MockWindow = Window & { reply: (chunks: Chunk[], end?: "end" | "cut") => void };

const restaurant = { id: "R001", name: "Dosa Corner", city: "Pune", cuisine: "South Indian", rating: 4.5, open_hours: "all day", is_open: true, price_band: 1, travel_minutes: 10 };
const cart = (quantity = 1) => ({
  restaurant, items: quantity ? [{ dish_id: "D0001", name: "Masala Dosa", quantity, unit_price: 150, line_total: 150 * quantity, spice_level: 2 }] : [],
  total: 150 * quantity, eta_minutes: 30, budget: 500, over_budget: false, warnings: [],
});
const order = (n: number, status = "PLACED") => ({
  order_id: `00000000-0000-0000-0000-00000000000${n}`, order_number: `TG-10000${n}`, status, restaurant_id: "R001", restaurant_name: `Kitchen ${n}`,
  items: [{ dish_id: "D0001", name: "Masala Dosa", quantity: 1, unit_price: 150 }], total: 150, deliver_to: "Home", eta_minutes: 30,
  placed_at: "2026-01-01T10:00:00Z", can_cancel: status === "PLACED", history: [{ status, at: "2026-01-01T10:00:00Z" }],
});
const dish = (n: number) => ({
  id: `D000${n}`, name: `Dish ${n}`, veg_type: "veg", jain_friendly: true, spice_level: 2, allergens: [], price: 100 + n, rating: 4.2,
  prep_minutes: 10, eta_minutes: 25, allowed_for_you: true, blocked_reason: null, card: n,
});
const found = (dishes: unknown[]) => result("search_restaurants", { city: "Pune", results: [{ restaurant, dishes }], total_matching_dishes: dishes.length, hidden_for_safety: 0, note: null });

const say = (text: string): Chunk[] => [{ type: "text-start", id: "t" }, { type: "text-delta", id: "t", delta: text }, { type: "text-end", id: "t" }];
const call = (toolName: string): Chunk => ({ type: "tool-input-available", toolCallId: toolName, toolName, input: {}, dynamic: true });
const result = (toolName: string, output: unknown): Chunk[] => [call(toolName), { type: "tool-output-available", toolCallId: toolName, output, dynamic: true }];
const START: Chunk = { type: "start" };
const FAILED: Chunk = { type: "error", errorText: "Genie had a problem. Please try again." };
const preview = result("preview_order", { confirmation_id: "c1", expires_at: "2099-01-01T00:00:00Z", cart: cart(), deliver_to: "Home", needs_second_confirmation: false, message: "" });

/** Answers the page's own requests, and hands the test control over Genie's replies. */
async function mock(page: Page) {
  const world = { orders: [] as unknown[], feedback: [] as unknown[], reads: [] as string[], cart: cart(0) as unknown, contact: { email: "asha@example.com", phone: "+919876543210" } as unknown, session: true, guest: true, auth: [] as unknown[], chats: [] as ChatBody[], posts: [] as { path: string; body: unknown }[], refuse: "" };
  await page.route("**/api/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname.replace("/api/", "");
    if (path === "chat") {
      world.chats.push(request.postDataJSON());
      return route.fulfill({ status: 200, body: "" });
    }
    if (path === "track") return route.fulfill({ status: 204 });
    if (path.startsWith("auth/")) {
      world.session = true;
      world.auth.push(request.postDataJSON());
      return route.fulfill({ json: {} });
    }
    if (request.method() === "POST") {
      world.posts.push({ path, body: request.postDataJSON() });
      return world.refuse ? route.fulfill({ status: 409, json: { error: { code: "REFUSED", message: world.refuse } } }) : route.fulfill({ json: {} });
    }
    if (request.method() === "PUT" && path === "twiggy/contact") {
      if (world.refuse) return route.fulfill({ status: 400, json: { error: { code: "INVALID_INPUT", message: world.refuse } } });
      world.contact = request.postDataJSON();
      return route.fulfill({ json: world.contact });
    }
    world.reads.push(path);
    if (!world.session) return route.fulfill({ status: 401, json: {} });
    if (path === "twiggy/profile") return route.fulfill({ json: { diet: "nonveg", allergens: [], unverified_allergens: [], city: "Pune", address_line: "", budget: 500, guest: world.guest } });
    if (path === "twiggy/contact") return route.fulfill({ json: world.contact });
    if (path === "twiggy/cart") return route.fulfill({ json: world.cart });
    if (path === "twiggy/orders") return route.fulfill({ json: world.orders });
    if (path === "twiggy/feedback") return route.fulfill({ json: world.feedback });
    return route.fulfill({ status: 404, json: { error: { message: `Not mocked: ${path}` } } });
  });
  // A routed answer arrives all at once, so replies that stop half way are streamed from inside the page.
  await page.addInitScript(() => {
    const real = window.fetch;
    const encoder = new TextEncoder();
    let stream: ReadableStreamDefaultController<Uint8Array>;
    window.fetch = async (input, init) => {
      if (String(input) !== "/api/chat") return real(input, init);
      const body = new ReadableStream<Uint8Array>({ start(controller) { stream = controller; } });
      init?.signal?.addEventListener("abort", () => stream.error(new DOMException("Stopped", "AbortError")));
      await real(input, { ...init, signal: undefined });
      return new Response(body, { headers: { "content-type": "text/event-stream" } });
    };
    (window as unknown as MockWindow).reply = (chunks, end) => {
      for (const chunk of chunks) stream.enqueue(encoder.encode(`data: ${JSON.stringify(chunk)}\n\n`));
      if (end === "end") stream.enqueue(encoder.encode("data: [DONE]\n\n"));
      if (end) stream.close();
    };
  });
  const reply = (chunks: Chunk[], end?: "end" | "cut") =>
    page.evaluate(([c, e]) => (window as unknown as MockWindow).reply(c, e), [chunks, end] as const);
  const ask = async (text: string, within: Page | Locator = page) => {
    const before = world.chats.length;
    await within.getByLabel("Message Genie").fill(text);
    await within.getByRole("button", { name: "Send" }).click();
    await expect.poll(() => world.chats.length).toBe(before + 1);
  };
  const answer = async (...chunks: Chunk[]) => {
    await reply([START, ...chunks, { type: "finish" }], "end");
    await expect(page.getByRole("button", { name: "Send" }).filter({ visible: true })).toBeVisible();
  };
  return { world, reply, ask, answer };
}
async function openChat(page: Page) {
  await page.goto("/chat");
  await expect(page.getByRole("button", { name: "Everything, Pune" })).toBeVisible();
}
async function askOnFront(page: Page, text: string) {
  await page.goto("/");
  await page.getByLabel("What do you feel like eating?").fill(text);
  await page.getByRole("button", { name: "Ask Genie" }).click();
  await expect(page.getByTestId("front-genie").getByText("One moment…")).toHaveCount(0, { timeout: 20_000 });
}
/** Pages left behind stay in the document, hidden. */
const seen = (page: Page, text: string) => page.getByText(text).filter({ visible: true });
const log = (page: Page) => page.getByRole("log", { name: "Conversation" });

test("reloading in the middle of a reply keeps the chat and drops the unfinished step", { tag: "@mock" }, async ({ page }) => {
  const { ask, reply, answer, world } = await mock(page);
  await openChat(page);
  await ask("first question");
  await answer(...say("first answer"));

  await ask("second question");
  await page.reload();
  await expect(seen(page, "second question")).toBeVisible();
  await expect(seen(page, "first answer")).toBeVisible();

  await ask("third question");
  await reply([START, ...say("half an answer"), call("search_restaurants")]);
  await expect(seen(page, "Searching nearby kitchens")).toBeVisible();
  await page.reload();
  await expect(seen(page, "half an answer")).toBeVisible();
  await expect(page.getByText("Searching nearby kitchens")).toHaveCount(0);

  await ask("fourth question");
  expect(world.chats.at(-1)!.messages.at(-1)!.parts[0].text).toBe("fourth question");
});

test("a question asked on the front page is still there in the full view, and back", { tag: "@mock" }, async ({ page }) => {
  const { reply, ask, answer, world } = await mock(page);
  await askOnFront(page, "a dosa please");
  await expect.poll(() => world.chats.length).toBe(1);
  await reply([START, ...say("Looking for a dosa")]);
  await expect(seen(page, "Looking for a dosa")).toBeVisible();
  await page.getByRole("link", { name: "Full view with cart" }).click();
  await page.waitForURL("**/chat");
  await expect(page.getByRole("button", { name: "Everything, Pune" })).toBeVisible();
  await expect(seen(page, "a dosa please")).toBeVisible();
  await expect(seen(page, "Looking for a dosa")).toBeVisible();
  await ask("make it spicy", page.getByRole("main").filter({ visible: true }));
  await answer(...say("Spicy it is"));
  await expect(seen(page, "Spicy it is")).toBeVisible();
  await page.goBack();
  await expect(page.getByTestId("front-genie").getByText("Spicy it is")).toBeVisible();
});

test("limits stated in the chat are shown, sent with everything and can be removed", { tag: "@mock" }, async ({ page }) => {
  const { ask, answer, world } = await mock(page);
  await openChat(page);
  await ask("no peanuts, I am jain");
  const [stated] = world.chats;
  expect(stated).toMatchObject({ limits: { diet: "jain" }, spoken: false, language: "en" });
  expect(stated.limits.exclude_allergens).toHaveLength(1);
  await answer(...found([dish(1), dish(2)]));
  const peanuts = page.getByRole("button", { name: /^Avoiding: peanuts?\. Remove$/ });
  await expect(peanuts).toBeVisible();
  await expect(page.getByRole("button", { name: "Diet: jain. Remove" })).toBeVisible();

  await page.getByRole("button", { name: "Add Dish 1, ₹101" }).click();
  await expect.poll(() => world.posts.length).toBe(1);
  expect(world.posts[0].body).toMatchObject({ dish_id: "D0001", ...stated.limits });

  // They outlive the message that stated them, and a reload.
  for (let i = 0; i < 16; i++) {
    await ask(`question ${i}`);
    await answer(...say(`answer ${i}`));
  }
  const latest = world.chats.at(-1)!;
  expect(latest.messages.length).toBeLessThanOrEqual(30);
  expect(latest.messages[0].role).toBe("user");
  expect(JSON.stringify(latest.messages)).not.toContain("no peanuts");
  expect(latest.limits).toEqual(stated.limits);
  await page.reload();
  await peanuts.click();
  await expect(peanuts).toHaveCount(0);
  await expect(page.getByLabel("Message Genie")).toBeFocused();
  await ask("something else");
  expect(world.chats.at(-1)!.limits).toEqual({ exclude_allergens: [], diet: "jain" });
  await answer(...say("Sure"));

  await page.getByRole("button", { name: "New chat" }).click();
  await expect(page.getByRole("list", { name: "Limits in this chat" })).toHaveCount(0);
  await ask("hello");
  expect(world.chats.at(-1)!.limits).toEqual({ exclude_allergens: [] });
});

test("a step cut off by Stop is not sent again", { tag: "@mock" }, async ({ page }) => {
  const { ask, reply, world } = await mock(page);
  await openChat(page);
  await ask("find me a dosa");
  await reply([START, ...say("Let me look"), call("search_restaurants")]);
  await expect(seen(page, "Searching nearby kitchens")).toBeVisible();
  await page.getByRole("button", { name: "Stop", exact: true }).click();
  await expect(page.getByText("Searching nearby kitchens")).toHaveCount(0);
  await ask("a biryani then");
  expect(world.chats[1].messages.flatMap((m) => m.parts).filter((p) => p.state === "input-available")).toEqual([]);
  expect(world.chats[1].messages).toHaveLength(3);
});

test("the front page can start a new chat", { tag: "@mock" }, async ({ page }) => {
  const { answer, world } = await mock(page);
  await askOnFront(page, "a dosa, no peanuts");
  await expect.poll(() => world.chats.length).toBe(1);
  const genie = page.getByTestId("front-genie");
  await expect(genie.getByRole("button", { name: "New chat" })).toBeDisabled();
  await answer(...say("Here is one"));
  await expect(genie.getByRole("button", { name: /Avoiding/ })).toHaveCount(1);
  await genie.getByRole("button", { name: "New chat" }).click();
  await expect(genie.getByText("Go ahead, I'm listening.")).toBeVisible();
  await expect(genie.getByRole("button", { name: /Avoiding/ })).toHaveCount(0);
  await expect(genie.getByLabel("Message Genie")).toBeFocused();
  expect(await page.evaluate(() => sessionStorage.getItem("genie:chat"))).toBe("[]");
});

test("a reply that fails after placing the order keeps its card and offers no retry", { tag: "@mock" }, async ({ page }) => {
  const { ask, reply, world } = await mock(page);
  await openChat(page);
  await ask("yes");
  world.orders = [order(1)];
  await reply([START, ...result("place_order", { status: "placed", order: order(1), confirmation_id: null, message: "" }), FAILED], "cut");
  await expect(page.getByRole("alert").filter({ hasText: "Your order was placed" })).toBeVisible();
  await expect(page.getByTestId("live-status")).toContainText("TG-100001");
  await expect(page.getByRole("button", { name: "Try again" })).toHaveCount(0);
});

test("an order whose result never arrived is noticed instead of placed again", { tag: "@mock" }, async ({ page }) => {
  const { ask, reply, world } = await mock(page);
  await openChat(page);
  await ask("yes");
  await reply([START, call("place_order")]);
  await expect(seen(page, "Placing the order")).toBeVisible();
  world.orders = [order(1)];
  await reply([FAILED], "cut");
  await expect(page.getByRole("alert").filter({ hasText: "Your order was placed" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Try again" })).toHaveCount(0);
  expect(world.chats).toHaveLength(1);
});

test("an ordinary failure can be tried again, with the limits", { tag: "@mock" }, async ({ page }) => {
  const { ask, reply, answer, world } = await mock(page);
  world.orders = [order(1, "DELIVERED")];
  await openChat(page);
  await ask("a dosa, no peanuts");
  await reply([START, FAILED], "cut");
  await page.getByRole("button", { name: "Try again" }).click();
  await expect.poll(() => world.chats.length).toBe(2);
  expect(world.chats[1].limits).toEqual(world.chats[0].limits);
  expect(world.chats[1].messages.at(-1)!.role).toBe("user");
  await answer(...say("Found one"));
  await expect(seen(page, "Found one")).toBeVisible();
});

test("a refused cart change or cancellation says why", { tag: "@mock" }, async ({ page }) => {
  const { world } = await mock(page);
  world.cart = cart(1);
  world.orders = [order(1)];
  await openChat(page);
  const alert = page.getByRole("alert").filter({ visible: true });
  world.refuse = "The kitchen just closed.";
  await page.getByRole("button", { name: "One more Masala Dosa" }).click();
  await expect(alert.filter({ hasText: "The kitchen just closed." })).toBeVisible();
  world.refuse = "The food is already being cooked.";
  await page.getByRole("button", { name: "Cancel order" }).click();
  await expect(alert.filter({ hasText: "The food is already being cooked." })).toBeVisible();
  await expect(alert.filter({ hasText: "The kitchen just closed." })).toHaveCount(0);
  world.refuse = "";
  await page.getByRole("button", { name: "One more Masala Dosa" }).click();
  await expect(page.getByText("The food is already being cooked.")).toHaveCount(0);
});

test("every order card in a chat follows its own order", { tag: "@mock" }, async ({ page }) => {
  const { ask, answer, world } = await mock(page);
  await openChat(page);
  const cards = page.getByTestId("live-status");
  for (const n of [1, 2]) {
    await ask(`order ${n}`);
    world.orders = [order(n), ...world.orders];
    await answer(...result("place_order", { status: "placed", order: order(n), confirmation_id: null, message: "" }));
    await expect(cards).toHaveCount(n);
  }
  world.orders = [order(2, "PREPARING"), order(1, "OUT_FOR_DELIVERY")];
  await ask("how is it going");
  await answer(...say("Both are moving"));
  await expect(cards.nth(0)).toContainText("On its way");
  await expect(cards.nth(1)).toContainText("Being cooked");
});

test("a group page forgets a lost connection once it is back", { tag: "@mock" }, async ({ page }) => {
  let online = false;
  await page.route("**/api/group/**", (route) => (online ? route.fulfill({ json: { restaurant: "Dosa Corner", items: [], total: 0, menu: [], added: [] } }) : route.abort()));
  await page.goto("/g/abc");
  const problem = page.getByText("Can't reach Twiggy. Check your connection.");
  await expect(problem).toBeVisible();
  online = true;
  await expect(page.getByRole("heading", { name: "Add your dishes from Dosa Corner" })).toBeVisible({ timeout: 10_000 });
  await expect(problem).toHaveCount(0);
});

test("focus follows the question and the yes", { tag: "@mock" }, async ({ page }) => {
  const { answer, world } = await mock(page);
  await askOnFront(page, "a dosa");
  const box = page.getByTestId("front-genie").getByLabel("Message Genie");
  await expect(box).toBeFocused();
  await expect.poll(() => world.chats.length).toBe(1);
  await answer(...preview);
  await page.getByRole("button", { name: "Yes, place the order" }).click();
  await expect.poll(() => world.chats.length).toBe(2);
  await expect(box).toBeFocused();
});

test("on a touch screen focus goes to the conversation, not the keyboard", { tag: "@mock" }, async ({ browser }) => {
  const page = await (await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })).newPage();
  const { ask, answer, world } = await mock(page);
  await openChat(page);
  await ask("a dosa");
  await answer(...preview);
  await page.getByRole("button", { name: "Yes, place the order" }).tap();
  await expect.poll(() => world.chats.length).toBe(2);
  await expect(log(page)).toBeFocused();
});

test("a visitor who must sign in is taken to the choice, then to the message box", { tag: "@mock" }, async ({ page }) => {
  const { world } = await mock(page);
  world.session = false;
  await askOnFront(page, "a dosa");
  const genie = page.getByTestId("front-genie");
  await expect(genie.getByRole("heading", { name: "How would you like to order?" })).toBeFocused();
  // A guest cannot go on without an email and a phone number.
  await genie.getByRole("button", { name: "Find my food" }).click();
  await expect(genie.getByLabel("Email")).toBeFocused();
  expect(world.auth).toEqual([]);
  await genie.getByLabel("Email").fill("asha@example.com");
  await genie.getByLabel("Phone").fill("98765 43210");
  await genie.getByRole("button", { name: "Find my food" }).click();
  await expect(genie.getByLabel("Message Genie")).toBeFocused();
  expect(world.auth).toMatchObject([{ email: "asha@example.com", phone: "98765 43210", diet: "veg" }]);
});

for (const place of ["the front page", "the full view"]) {
  test(`someone from before contacts is asked for one on ${place}`, { tag: "@mock" }, async ({ page }) => {
    const { world } = await mock(page);
    world.contact = null;
    if (place === "the front page") await askOnFront(page, "a dosa");
    else await page.goto("/chat");
    await expect(page.getByRole("heading", { name: "Where should we send order updates?" })).toBeVisible();
    await expect(page.getByLabel("Message Genie")).toHaveCount(0);
    await page.getByLabel("Email").fill("asha@example.com");
    await page.getByLabel("Phone").fill("123");
    world.refuse = "enter a 10-digit mobile number";
    await page.getByRole("button", { name: "Save and continue" }).click();
    await expect(page.getByRole("alert").filter({ hasText: "10-digit" })).toBeVisible();
    world.refuse = "";
    await page.getByLabel("Phone").fill("98765 43210");
    await page.getByRole("button", { name: "Save and continue" }).click();
    await expect(page.getByLabel("Message Genie")).toBeVisible();
    // The question asked before is sent now, not lost.
    if (place === "the front page") await expect.poll(() => world.chats.length).toBe(1);
  });
}

test("the contact can be changed in the profile", { tag: "@mock" }, async ({ page }) => {
  const { world } = await mock(page);
  await openChat(page);
  await page.getByRole("button", { name: "Everything, Pune" }).click();
  await expect(page.getByLabel("Phone")).toHaveValue("+919876543210");
  await page.getByLabel("Phone").fill("123");
  world.refuse = "enter a 10-digit mobile number";
  await page.getByRole("button", { name: "Save profile" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "10-digit" })).toBeInViewport();
  world.refuse = "";
  await page.getByLabel("Phone").fill("91234 56789");
  await page.getByRole("button", { name: "Save profile" }).click();
  await expect.poll(() => world.contact).toEqual({ email: "asha@example.com", phone: "91234 56789" });
});

test("new text scrolls only a reader who is at the end", { tag: "@mock" }, async ({ page }) => {
  const { ask, answer, reply } = await mock(page);
  await openChat(page);
  const view = log(page);
  const fromEnd = () => view.evaluate((v) => v.scrollHeight - v.scrollTop - v.clientHeight);
  const lines = (n: number) => "One more line about dinner.\n".repeat(n);
  await ask("tell me a lot");
  await answer(...say(lines(80)));
  await expect.poll(fromEnd).toBeLessThan(5);

  await ask("go on");
  await reply([START, { type: "text-start", id: "t" }, { type: "text-delta", id: "t", delta: `${lines(10)}SO FAR\n` }]);
  await expect(view.getByText("SO FAR")).toBeAttached();
  await expect.poll(fromEnd).toBeLessThan(5);
  await view.hover();
  await page.mouse.wheel(0, -900);
  await expect.poll(fromEnd).toBeGreaterThan(800);
  const before = await view.evaluate((v) => v.scrollTop);
  await reply([{ type: "text-delta", id: "t", delta: `${lines(20)}THE END` }, { type: "text-end", id: "t" }, { type: "finish" }], "end");
  await expect(view.getByText("THE END")).toBeAttached();
  await expect(page.getByRole("button", { name: "Send" })).toBeVisible();
  expect(await view.evaluate((v) => v.scrollTop)).toBe(before);

  // Asking something always shows the question.
  await ask("thanks");
  await expect.poll(fromEnd).toBeLessThan(5);
  // A picture menu is shown from its start.
  await answer(...found(Array.from({ length: 9 }, (_, i) => dish(i + 1))));
  await expect(view.getByLabel("Number 1", { exact: true })).toBeInViewport();
});

for (const width of [390, 320]) {
  test(`the front page fits a ${width} px phone`, { tag: "@mock" }, async ({ browser }) => {
    const page = await (await browser.newContext({ viewport: { width, height: 800 }, reducedMotion: "reduce" })).newPage();
    await mock(page);
    await page.goto("/");
    await page.evaluate(() => document.fonts.ready);
    const room = await page.getByLabel("What do you feel like eating?").evaluate((input: HTMLInputElement) => {
      const style = getComputedStyle(input);
      const pen = document.createElement("canvas").getContext("2d")!;
      pen.font = style.font;
      return input.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight) - pen.measureText(input.placeholder).width;
    });
    expect(room).toBeGreaterThan(0);
    for (const link of await page.getByRole("banner").getByRole("link").all()) expect((await link.boundingBox())!.height).toBeLessThan(50);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  });
}

test("the front page says how to reach us", { tag: "@mock" }, async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto("/");
  const link = page.getByRole("contentinfo").getByRole("link", { name: "info@masumkabirbiswas.com" });
  await link.scrollIntoViewIfNeeded();
  await expect(link).toHaveAttribute("href", "mailto:info@masumkabirbiswas.com");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  await page.screenshot({ path: "test-results/contact.png" });
});

const arrived = (n: number, minutesAgo = 1) => {
  const at = new Date(Date.now() - minutesAgo * 60_000).toISOString();
  return { ...order(n, "DELIVERED"), placed_at: at, history: [{ status: "DELIVERED", at }] };
};
const notice = (page: Page) => page.getByTestId("order-notice");

test("a placed order is announced, and its delivery asks for feedback once", { tag: "@mock" }, async ({ page }) => {
  const { world } = await mock(page);
  world.orders = [order(1)];
  await openChat(page);
  await expect(notice(page)).toContainText("Your order is in");
  world.orders = [arrived(1)];
  await expect(notice(page)).toContainText("Your food is here", { timeout: 15_000 });

  const send = notice(page).getByRole("button", { name: "Send feedback" });
  await send.click();
  await expect(notice(page).getByRole("alert")).toContainText("Choose from one to five stars");
  // The stars are ordinary radio buttons, so the keyboard works.
  await notice(page).getByRole("radio", { name: "3 stars, Fine" }).focus();
  await page.keyboard.press("ArrowRight");
  await expect(notice(page).getByRole("radio", { name: "4 stars, Good" })).toBeChecked();
  await notice(page).getByLabel("Anything to add?").fill("Hot and quick");

  world.refuse = "Try later.";
  await send.click();
  await expect(notice(page).getByRole("alert")).toHaveText("Try later.");
  await expect(notice(page).getByLabel("Anything to add?")).toHaveValue("Hot and quick");
  world.refuse = "";
  await send.click();
  await expect(page.getByTestId("order-thanks")).toBeVisible();
  expect(world.posts.at(-1)).toEqual({ path: `twiggy/orders/${order(1).order_id}/feedback`, body: { stars: 4, comment: "Hot and quick" } });
  await page.reload();
  await expect(page.getByRole("button", { name: "Everything, Pune" })).toBeVisible();
  await page.waitForTimeout(1000);
  await expect(notice(page)).toHaveCount(0);
});

test("someone who left hears of the delivery on the front page, on a phone", { tag: "@mock" }, async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  const { world } = await mock(page);
  await page.goto("/");
  await page.waitForTimeout(1000);
  // Only the top bar asks who is here. Nobody's orders are looked up.
  expect(world.reads).toEqual(["twiggy/profile"]);

  world.orders = [order(1)];
  await page.goto("/orders");
  await expect(notice(page)).toContainText("Your order is in");
  world.orders = [arrived(1)];
  await page.goto("/");
  await expect(notice(page)).toContainText("Your food is here");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  await notice(page).getByRole("button", { name: "Send feedback" }).scrollIntoViewIfNeeded();
  await expect(notice(page).getByRole("button", { name: "Send feedback" })).toBeInViewport({ ratio: 1 });
  await page.screenshot({ path: "test-results/notice-phone.png" });
  await notice(page).getByRole("button", { name: "Close" }).click();
  await expect(notice(page)).toHaveCount(0);
  await page.reload();
  await page.waitForTimeout(1000);
  await expect(notice(page)).toHaveCount(0);
});

test("an order rated on another device is not asked about", { tag: "@mock" }, async ({ page }) => {
  const { world } = await mock(page);
  world.orders = [arrived(1)];
  world.feedback = [{ order_id: order(1).order_id, stars: 2, comment: "Cold" }];
  await page.goto("/orders");
  await page.getByRole("button", { name: "You gave 2 of 5 stars. Change" }).click();
  await expect(page.getByLabel("Anything to add?")).toHaveValue("Cold");
  await expect(page.getByRole("radio", { name: "2 stars, Not great" })).toBeChecked();
  await expect(notice(page)).toHaveCount(0);
  await page.getByRole("button", { name: "Update feedback" }).click();
  await expect.poll(() => world.posts.length).toBe(1);
});

test("alerts are asked for only on a tap, and reach a hidden tab", { tag: "@mock" }, async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as { alerts: string[]; asked: number };
    w.alerts = [];
    w.asked = 0;
    class Fake {
      static permission = "default";
      static requestPermission = async () => { w.asked++; return (Fake.permission = "granted"); };
      onclick = null;
      constructor(title: string) { w.alerts.push(title); }
    }
    Object.defineProperty(window, "Notification", { value: Fake });
  });
  const read = () => page.evaluate(() => { const w = window as unknown as { alerts: string[]; asked: number }; return { alerts: w.alerts, asked: w.asked }; });
  const { world } = await mock(page);
  world.orders = [order(1)];
  await openChat(page);
  await expect(notice(page)).toBeVisible();
  expect(await read()).toEqual({ alerts: [], asked: 0 });
  await notice(page).getByRole("button", { name: "Alert me when it arrives" }).click();
  await expect(notice(page)).toContainText("Keep a Twiggy tab open");
  await page.evaluate(() => Object.defineProperty(document, "hidden", { value: true, configurable: true }));
  world.orders = [arrived(1)];
  await expect.poll(read, { timeout: 15_000 }).toEqual({ alerts: ["Your food is here"], asked: 1 });
});

test("the link in a delivered email opens the rating on any device", { tag: "@mock" }, async ({ page }) => {
  const { world } = await mock(page);
  world.session = false;
  const { order_id } = order(1);
  const secret = `rate_${"a".repeat(64)}`;
  let sent: unknown;
  await page.route(`**/api/receipt/${order_id}`, (route) => route.fulfill({ json: { ...order(1, "DELIVERED"), city: "Pune" } }));
  await page.route(`**/api/rate/${secret}`, (route) => {
    if (route.request().method() === "GET") return route.fulfill({ json: { order_id, given: null } });
    sent = route.request().postDataJSON();
    return route.fulfill({ json: {} });
  });
  await page.goto(`/order/${order_id}#rate=${secret}`);
  const box = page.getByRole("region", { name: "Your feedback" });
  await expect(box).toBeInViewport();
  await box.getByText("☆").nth(4).click();
  await box.getByRole("button", { name: "Send feedback" }).click();
  await expect(box.getByText("Thank you for your feedback.")).toBeVisible();
  expect(sent).toEqual({ stars: 5, comment: "" });

  // The plain receipt link, which people may share, offers no rating.
  await page.goto("about:blank");
  await page.goto(`/order/${order_id}`);
  await expect(page.getByTestId("receipt")).toBeVisible();
  await expect(box).toHaveCount(0);
});

test("the front page knows who is signed in", { tag: "@mock" }, async ({ page }) => {
  const { world } = await mock(page);
  world.session = false;
  await page.goto("/");
  const nav = page.getByRole("navigation", { name: "Site" });
  await expect(nav.getByRole("link", { name: "Sign in" })).toBeVisible();
  world.session = true;
  await page.reload();
  await expect(nav.getByRole("link", { name: "Dashboard" })).toHaveAttribute("href", "/chat");
  await expect(nav.getByRole("link", { name: "Sign in" })).toHaveCount(0);
  await nav.getByRole("link", { name: "MCP" }).click();
  await page.waitForURL("**/connect");
});

test("a token needs an account, and the page says how to get one", { tag: "@mock" }, async ({ page }) => {
  const { world } = await mock(page);
  let made = 0;
  await page.route("**/api/twiggy/mcp-token", (route) => { made += 1; return route.fulfill({ status: 201, json: { token: "twm_test" } }); });
  const create = page.getByRole("button", { name: "Create token" });

  world.session = false;
  await page.goto("/connect");
  await expect(page.getByText("Sign in first.")).toBeVisible();
  await expect(create).toBeDisabled();
  await page.getByRole("link", { name: "Create account" }).click();
  await expect(page.getByLabel("Password")).toBeVisible();
  await page.getByLabel("Email").fill("asha@example.com");
  await page.getByLabel("Password").fill("correct horse");
  await page.getByLabel("Phone").fill("98765 43210");
  world.guest = false;
  await page.getByRole("button", { name: "Create account" }).last().click();
  // Straight back to where they were going.
  await page.waitForURL("**/connect");
  await create.click();
  await expect(page.getByText("twm_test", { exact: true })).toBeVisible();
  await expect(page.getByText(/claude mcp add .*Bearer twm_test/)).toBeVisible();
  expect(made).toBe(1);

  world.guest = true;
  await page.reload();
  await expect(page.getByText("a token needs an account")).toBeVisible();
  await expect(create).toBeDisabled();
  world.guest = false;
  await page.getByLabel("Email").fill("asha@example.com");
  await page.getByLabel("Password").fill("correct horse");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(create).toBeEnabled();
});

for (const width of [320, 390]) {
  test(`the top bars fit a ${width} px phone when signed in`, { tag: "@mock" }, async ({ page }) => {
    await page.setViewportSize({ width, height: 760 });
    await mock(page);
    for (const path of ["/", "/connect", "/orders", "/chat"]) {
      await page.goto(path);
      await expect(page.getByRole("link", { name: "Twiggy Genie" }).first()).toBeVisible();
      await page.waitForTimeout(400);
      expect(await page.evaluate(() => document.documentElement.scrollWidth), path).toBeLessThanOrEqual(width);
      if (path === "/" || path === "/connect") await page.screenshot({ path: `test-results/bar-${width}${path.replace("/", "-")}.png` });
    }
  });
}

test("a wrong address leads back to the site", { tag: "@mock" }, async ({ page }) => {
  await mock(page);
  expect((await page.goto("/nope"))?.status()).toBe(404);
  await page.getByRole("link", { name: "Go to the front page" }).click();
  await expect(page.getByLabel("What do you feel like eating?")).toBeVisible();
});
