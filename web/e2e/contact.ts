import type { Locator, Page } from "@playwright/test";

/** What a guest must give. No email is ever sent to example.com. */
export async function fillContact(where: Page | Locator) {
  await where.getByLabel("Email").fill("e2e@example.com");
  await where.getByLabel("Phone").fill("98765 43210");
}
