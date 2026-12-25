import { expect, test } from "@playwright/test";
import { fillContact } from "./contact";

test("an empty question gets a hint", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Ask Genie" }).click();
  await expect(page.getByText("Type a dish, a mood or a budget first.")).toBeVisible();
});

test("a first visitor asks, orders and stays on the front page", { tag: "@llm" }, async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("What do you feel like eating?").fill("a spicy dosa under 400");
  await page.getByRole("button", { name: "Ask Genie" }).click();
  const genie = page.getByTestId("front-genie");
  await expect(genie.getByText("a spicy dosa under 400")).toBeVisible();
  await genie.getByText("Peanut", { exact: true }).click();
  await fillContact(genie);
  await genie.getByRole("button", { name: "Find my food" }).click();
  await genie.getByRole("button", { name: "Yes, place the order" }).click({ timeout: 40_000 });
  await expect(genie.getByTestId("live-status")).toContainText("Order placed", { timeout: 30_000 });
  expect(new URL(page.url()).pathname).toBe("/");
  expect((await (await page.request.get("/api/twiggy/profile")).json()).allergens).toEqual(["peanut"]);
  // The full view continues the same conversation.
  await genie.getByRole("link", { name: "Full view with cart" }).click();
  await page.waitForURL("**/chat");
  const visible = (text: string) => page.getByText(text).filter({ visible: true });
  await expect(visible("a spicy dosa under 400")).toBeVisible();
  // What happens there is there on return too.
  await page.getByRole("button", { name: "New chat" }).click();
  await page.goBack();
  await expect(visible("Go ahead, I'm listening.")).toBeVisible();
});

test("a dish in the gallery asks Genie for it", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Rasmalai" }).click();
  await expect(page.getByTestId("front-genie").getByText("Rasmalai")).toBeVisible();
});
