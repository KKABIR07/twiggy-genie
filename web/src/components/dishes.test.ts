import { readFileSync } from "node:fs";
import path from "node:path";
import { expect, test } from "vitest";
import { GALLERY } from "./dishes";

const read = (file: string) => JSON.parse(readFileSync(path.join(__dirname, "../../../backend/data", file), "utf8"));

// Bengaluru is what a new visitor gets unless they change it.
test("every dish in the gallery is on sale in the city people start with", () => {
  const open = new Set(read("restaurants.json").filter((r: { city: string; is_open: boolean }) => r.city === "Bengaluru" && r.is_open).map((r: { id: string }) => r.id));
  const names: string[] = read("dishes.json").filter((d: { restaurant_id: string }) => open.has(d.restaurant_id)).map((d: { name: string }) => d.name);
  for (const [dish] of GALLERY) expect(names.some((n) => n.startsWith(dish)), dish).toBe(true);
});
