import { expect, it } from "vitest";
import { encodeWav, isWav } from "./wav";

it("writes a valid 16 kHz mono file and clips loud samples", () => {
  const wav = encodeWav(new Float32Array([0, 1, -1, 5]));
  expect(isWav(wav)).toBe(true);
  expect(wav.byteLength).toBe(52);
  const view = new DataView(wav);
  expect([46, 48, 50].map((at) => view.getInt16(at, true))).toEqual([32767, -32767, 32767]);
});
it("rejects anything else", () => {
  expect(isWav(new ArrayBuffer(10))).toBe(false);
  expect(isWav(new TextEncoder().encode("x".repeat(100)).buffer as ArrayBuffer)).toBe(false);
});
