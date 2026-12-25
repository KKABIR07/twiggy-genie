import { expect, test } from "@playwright/test";
import { fillContact } from "./contact";

test("browsing shows a picture menu that can be ordered by number or tap", { tag: "@llm" }, async ({ page }) => {
  await page.goto("/start");
  await fillContact(page);
  await page.getByRole("button", { name: "Start ordering" }).click();
  await page.waitForURL("**/chat");
  await page.getByRole("button", { name: "Show me spicy dishes" }).click();
  const menu = page.getByTestId("dish-menu");
  await expect(menu.getByRole("listitem").nth(3)).toBeVisible({ timeout: 40_000 });
  await expect(menu.getByLabel("Number 1", { exact: true })).toBeInViewport();
  const cart = async () => (await (await page.request.get("/api/twiggy/cart")).json()).items as { name: string }[];
  expect(await cart()).toEqual([]);
  await expect.poll(() => menu.locator("img").evaluateAll((imgs) => imgs.every((i) => (i as HTMLImageElement).naturalWidth > 0)), { timeout: 15_000 }).toBe(true);

  const second = (await menu.getByRole("listitem").nth(1).getByRole("button").getAttribute("aria-label"))!.match(/^Add (.+), ₹/)![1];
  await page.getByLabel("Message Genie").fill("number two please");
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.getByRole("button", { name: "Yes, place the order" })).toBeVisible({ timeout: 40_000 });
  expect((await cart()).map((i) => i.name)).toEqual([second]);
});

test("a tap adds the dish and leads to the preview", { tag: "@llm" }, async ({ page }) => {
  await page.goto("/start");
  await fillContact(page);
  await page.getByRole("button", { name: "Start ordering" }).click();
  await page.waitForURL("**/chat");
  await page.getByLabel("Message Genie").fill("menu dikhao, mujhe naam nahi pata");
  await page.getByRole("button", { name: "Send" }).click();
  const menu = page.getByTestId("dish-menu");
  await menu.getByRole("button", { name: /^Add / }).first().click({ timeout: 40_000 });
  await menu.getByRole("button", { name: /Review order/ }).click();
  await expect(page.getByRole("button", { name: "Yes, place the order" })).toBeVisible({ timeout: 40_000 });
});
