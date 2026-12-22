import { expect, it } from "vitest";
import { cleanTranscript } from "./transcript";

it.each([
  [" Haa, order kar do.\n", "Haa, order kar do."],
  [" [BLANK_AUDIO]\n", ""],
  ["[sound of water running]", ""],
  ["(music) dosa please", "dosa please"],
  ["ॐ ".repeat(70), ""],
  ["...", ""],
  ["yes", "yes"],
])("%s", (raw, clean) => expect(cleanTranscript(raw)).toBe(clean));
