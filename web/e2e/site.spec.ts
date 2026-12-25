import { expect, test, type Page } from "@playwright/test";
import { fillContact } from "./contact";

async function guest(page: Page) {
  await page.goto("/start");
  await fillContact(page);
  await page.getByRole("button", { name: "Start ordering" }).click();
  await page.waitForURL("**/chat");
  await expect(page.getByRole("heading", { name: "What are you hungry for?" })).toBeVisible();
}

test("3D dishes react to the pointer", async ({ page }) => {
  await page.goto("/");
  const stage = page.getByTestId("stage");
  await expect(stage.locator("canvas")).toBeVisible();
  await page.getByRole("button", { name: "A rice dish for two" }).hover();
  // Test browsers draw 3D without a graphics card, so the first frame can take a while.
  await expect(stage.getByText("From jeera rice to biryani, by city.")).toBeVisible({ timeout: 20_000 });
  const box = (await stage.boundingBox())!;
  await expect(async () => {
    for (const x of [0.5, 0.55, 0.6]) {
      await page.mouse.move(box.x + box.width * x, box.y + box.height * 0.42, { steps: 4 });
      await expect(stage.locator("b")).toBeVisible({ timeout: 700 });
    }
  }).toPass();
});

test("reduced motion gets a still picture", async ({ browser }) => {
  const page = await (await browser.newContext({ reducedMotion: "reduce" })).newPage();
  await page.goto("/");
  const still = page.getByTestId("stage").getByRole("img");
  await expect(still).toHaveCSS("opacity", "1");
  expect(await still.evaluate((img: HTMLImageElement) => img.decode().then(() => img.naturalWidth))).toBeGreaterThan(1000);
  await expect(page.locator("canvas")).toHaveCount(0);
});

test("pages fit a phone", async ({ browser }) => {
  const page = await (await browser.newContext({ viewport: { width: 360, height: 740 } })).newPage();
  for (const path of ["/", "/start"]) {
    await page.goto(path);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  }
});

test("the chat page needs a session and hides the token", async ({ page }) => {
  await page.goto("/chat");
  await page.waitForURL("**/start");
  await guest(page);
  expect(await page.evaluate(() => document.cookie)).not.toContain("twiggy");
  expect((await page.request.post("/api/twiggy/orders", { data: {} })).status()).toBe(404);
});

test("asks, previews and orders only after yes", { tag: "@llm" }, async ({ page }) => {
  await guest(page);
  await page.getByLabel("Message Genie").fill("something spicy under 300, no peanuts");
  await page.getByRole("button", { name: "Send" }).click();
  const yes = page.getByRole("button", { name: "Yes, place the order" });
  await expect(yes).toBeVisible({ timeout: 40_000 });
  const orders = async () => (await (await page.request.get("/api/twiggy/orders")).json()).length;
  expect(await orders()).toBe(0);
  await yes.click();
  await expect(page.getByTestId("live-status")).toContainText("Order placed", { timeout: 30_000 });
  expect(await orders()).toBe(1);
});
