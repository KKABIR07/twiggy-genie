import { expect, test, type Page } from "@playwright/test";

async function guest(page: Page) {
  await page.goto("/start");
  await page.getByRole("button", { name: "Start ordering" }).click();
  await page.waitForURL("**/chat");
}

test("suggestions follow the time and weather", async ({ page }) => {
  await guest(page);
  await expect(page.getByText(/(Morning|Afternoon|Evening|Night|Late night) in Bengaluru/)).toBeVisible();
});

test("a friend adds a dish from the shared link", async ({ page, browser }) => {
  await guest(page);
  await page.request.post("/api/twiggy/cart/items", { data: { dish_id: "D0001" } });
  await page.reload();
  await page.locator("aside").getByRole("button", { name: "Order with friends" }).click();
  const link = await page.locator("aside").getByTestId("group-link").getAttribute("href");

  const friend = await (await browser.newContext({ viewport: { width: 390, height: 800 } })).newPage();
  await friend.goto(link!);
  await friend.getByLabel("Your name").fill("Riya");
  await friend.getByRole("button", { name: "See the menu" }).click();
  await friend.getByText("Gluten", { exact: true }).click();
  await expect(friend.getByRole("button", { name: /Add Rava Upma/ })).toHaveCount(0);
  await friend.getByRole("button", { name: "Add Idli Sambar, ₹286" }).first().click();
  await expect(friend.getByText("Riya added 1 × Idli Sambar")).toBeVisible();
  // The host sees it without reloading.
  await expect(page.locator("aside").getByText("Idli Sambar")).toBeVisible({ timeout: 10_000 });
  await expect(page.locator("aside").getByText("₹629", { exact: true })).toBeVisible();
});

test("voice in, voice out", { tag: "@llm" }, async ({ page }) => {
  // The browser's speech engines are replaced; everything between them is real.
  await page.addInitScript(() => {
    const w = window as unknown as Record<string, unknown>;
    w.said = [];
    w.webkitSpeechRecognition = w.SpeechRecognition = class {
      onresult?: (e: unknown) => void; onend?: () => void;
      start() {
        setTimeout(() => {
          this.onresult?.({ results: [Object.assign([{ transcript: "kuch teekha khilao 300 ke under" }], { isFinal: true })] });
          this.onend?.();
        }, 200);
      }
      stop() {} abort() {}
    };
    speechSynthesis.speak = (u) => void (w.said as string[]).push(u.text);
  });
  await guest(page);
  await page.getByRole("button", { name: "Talk to Genie" }).click();
  await expect(page.getByText("kuch teekha khilao 300 ke under")).toBeVisible();
  await expect(page.getByRole("button", { name: "Yes, place the order" })).toBeVisible({ timeout: 40_000 });
  await expect.poll(() => page.evaluate(() => (window as unknown as { said: string[] }).said.length)).toBe(1);
});
