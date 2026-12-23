import { describe, expect, it } from "vitest";
import { addressOf, allowMessage } from "./limits";

describe("chat limits", () => {
  it("stops one address with many guests, and leaves everyone else alone", () => {
    let allowed = 0;
    for (let guest = 0; guest < 100; guest++) {
      for (let i = 0; i < 40; i++) if (allowMessage(`guest${guest}`, "203.0.113.1")) allowed++;
    }
    expect(allowed).toBe(80);
    expect(allowMessage("someone", "198.51.100.7")).toBe(true);
  });
  it("limits one user", () => {
    const results = Array.from({ length: 41 }, () => allowMessage("busy", "198.51.100.8"));
    expect(results.filter(Boolean)).toHaveLength(40);
  });
  it("uses only the address our proxy added", () => {
    expect(addressOf(new Headers({ "x-forwarded-for": "1.1.1.1, 9.9.9.9" }))).toBe("9.9.9.9");
    expect(addressOf(new Headers())).toBe("direct");
  });
});
