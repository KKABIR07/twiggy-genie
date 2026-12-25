import { expect, test } from "@playwright/test";
import { fillContact } from "./contact";

test("a guest tracks an order, opens the receipt elsewhere and keeps it as an account", { tag: "@llm" }, async ({ page, browser }) => {
  await page.goto("/start");
  await fillContact(page);
  await page.getByRole("button", { name: "Start ordering" }).click();
  await page.waitForURL("**/chat");
  await page.getByLabel("Message Genie").fill("a masala dosa please");
  await page.getByRole("button", { name: "Send" }).click();
  await page.getByRole("button", { name: "Yes, place the order" }).click({ timeout: 40_000 });
  const status = page.getByTestId("live-status");
  const number = (await status.getByText(/TG-\d+/).textContent({ timeout: 30_000 }))!;
  const link = (await status.getByRole("link").getAttribute("href"))!;

  // Another device, not signed in.
  const other = await (await browser.newContext()).newPage();
  await other.goto(link);
  const receipt = other.getByTestId("receipt");
  await expect(receipt.getByText(number)).toBeVisible();
  await expect(receipt.getByText("Order placed")).toBeVisible();
  await expect(receipt.getByText(/City centre/)).toHaveCount(0);
  await other.goto("/orders");
  await other.waitForURL("**/start?next=/orders");

  await page.goto("/orders");
  await expect(page.getByText(new RegExp(number))).toBeVisible();
  const email = `guest-${Date.now()}@example.com`;
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill("correct horse");
  await page.getByRole("button", { name: "Keep my orders" }).click();
  await expect(page.getByRole("heading", { name: "Keep these orders" })).toHaveCount(0);

  // The other device signs in and finds the same order.
  await other.getByRole("button", { name: "Sign in", exact: true }).first().click();
  await other.getByLabel("Email").fill(email);
  await other.getByLabel("Password").fill("correct horse");
  await other.getByRole("button", { name: "Sign in", exact: true }).last().click();
  await other.waitForURL("**/orders");
  await expect(other.getByText(new RegExp(number))).toBeVisible();
});

test("talking first shows the ways to sign in", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Or just say it" }).click();
  const genie = page.getByTestId("front-genie");
  for (const name of ["Try as guest", "Create account", "Sign in"]) await expect(genie.getByRole("button", { name, exact: true })).toBeVisible();
});
