import path from "node:path";
import { expect, test } from "@playwright/test";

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

test("voice in, voice out", { tag: "@llm" }, async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as { said: string[]; SpeechRecognition: unknown; webkitSpeechRecognition: unknown };
    w.said = [];
    w.SpeechRecognition = w.webkitSpeechRecognition = undefined; // must not be needed
    speechSynthesis.speak = (u) => void w.said.push(u.text);
  });
  await page.goto("/start");
  await page.getByRole("button", { name: "Start ordering" }).click();
  await page.waitForURL("**/chat");
  await page.getByRole("button", { name: "Talk to Genie" }).click();
  await expect(page.getByRole("button", { name: "Stop listening" })).toBeVisible();
  // It stops by itself when the speaker pauses.
  await expect(page.getByText(/something spicy under 300 rupees, no peanuts/i)).toBeVisible({ timeout: 25_000 });
  await expect(page.getByRole("button", { name: "Yes, place the order" })).toBeVisible({ timeout: 40_000 });
  await expect.poll(() => page.evaluate(() => (window as unknown as { said: string[] }).said.length)).toBe(1);
});
