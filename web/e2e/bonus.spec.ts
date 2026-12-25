import { expect, test, type Page } from "@playwright/test";
import { fillContact } from "./contact";

async function guest(page: Page) {
  await page.goto("/start");
  await fillContact(page);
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
