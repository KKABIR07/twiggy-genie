import { expect, it } from "vitest";
import { audioWindow, cleanTranscript } from "./transcript";

it.each([
  [" Haa, order kar do.\n", "Haa, order kar do."],
  [" [BLANK_AUDIO]\n", ""],
  ["[sound of water running]", ""],
  ["(music) dosa please", "dosa please"],
  ["ॐ ".repeat(70), ""],
  ["...", ""],
  ["yes", "yes"],
])("%s", (raw, clean) => expect(cleanTranscript(raw)).toBe(clean));

it("widens the window only for long recordings", () => {
  expect(audioWindow(44 + 32_000 * 3)).toBe(512);
  expect(audioWindow(44 + 32_000 * 20)).toBe(1200);
  expect(audioWindow(44 + 32_000 * 60)).toBe(1500);
});
