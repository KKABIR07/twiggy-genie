import path from "node:path";
import { expect, test } from "@playwright/test";
import { fillContact } from "./contact";

// The browser hears this recording through its microphone. Our own voice engine does the rest.
test.use({
  permissions: ["microphone"],
  launchOptions: {
    args: [
      "--use-fake-device-for-media-stream",
      "--use-fake-ui-for-media-stream",
      `--use-file-for-fake-audio-capture=${path.join(__dirname, "speech.wav")}`,
    ],
  },
});

test("talk on the front page and Genie talks back", { tag: "@llm" }, async ({ page }) => {
  const spoken: { text: string; at: number; bytes: number }[] = [];
  let asked = 0;
  page.on("request", (r) => {
    if (r.url().endsWith("/api/chat") && !asked) asked = Date.now();
  });
  page.on("response", async (r) => {
    if (!r.url().endsWith("/api/speak") || r.status() !== 200) return;
    const at = Date.now();
    const bytes = (await r.body().catch(() => Buffer.alloc(0))).length;
    spoken.push({ text: r.request().postDataJSON().text, at, bytes });
  });
  await page.addInitScript(() => {
    const w = window as unknown as Record<string, unknown>;
    w.SpeechRecognition = w.webkitSpeechRecognition = undefined; // must not be needed
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Or just say it" }).click();
  const genie = page.getByTestId("front-genie");
  await fillContact(genie);
  await genie.getByRole("button", { name: "Start talking" }).click();
  await expect(genie.getByRole("button", { name: "Stop listening" })).toBeVisible();
  // It stops by itself when the speaker pauses.
  await expect(genie.getByText(/something spicy under 300 rupees, no peanuts/i).first()).toBeVisible({ timeout: 25_000 });
  await expect(genie.getByRole("button", { name: "Genie answers aloud" })).toHaveAttribute("aria-pressed", "true");
  await expect(genie.getByRole("button", { name: "Yes, place the order" })).toBeVisible({ timeout: 40_000 });
  await expect.poll(() => spoken.length, { timeout: 20_000 }).toBeGreaterThan(2);
  expect(Math.min(...spoken.map((s) => s.bytes))).toBeGreaterThan(5_000);
  console.log(spoken.map((s) => `${s.at - asked} ms: ${s.text}`).join("\n"));
});
