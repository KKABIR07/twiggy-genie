import path from "node:path";
import { expect, test } from "@playwright/test";
import { fillContact } from "./contact";

test.use({
  permissions: ["microphone"],
  launchOptions: {
    args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", `--use-file-for-fake-audio-capture=${path.join(__dirname, "speech-hi.wav")}`],
  },
});

test("Hindi is heard, searched and answered in Hindi", { tag: "@llm" }, async ({ page }) => {
  const spoken: string[] = [];
  page.on("request", (r) => void (r.url().endsWith("/api/speak") && spoken.push(r.postDataJSON().text)));
  await page.goto("/start");
  await fillContact(page);
  await page.getByRole("button", { name: "Start ordering" }).click();
  await page.waitForURL("**/chat");
  await page.getByRole("button", { name: "Talk to Genie" }).click();
  await expect(page.getByText(/कुछ तीखा खिलाओ तीन सौ/).first()).toBeVisible({ timeout: 25_000 });
  await expect(page.getByRole("button", { name: "Yes, place the order" })).toBeVisible({ timeout: 40_000 });
  await expect.poll(() => spoken.length, { timeout: 15_000 }).toBeGreaterThan(1);
  expect(spoken[0]).toMatch(/देख|ढूँढ/);
  expect(spoken.every((s) => /[\u0900-\u097F]/.test(s))).toBe(true);
  const cart = await (await page.request.get("/api/twiggy/cart")).json();
  expect(cart.total).toBeLessThanOrEqual(300);
});
