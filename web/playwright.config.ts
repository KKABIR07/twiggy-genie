import { defineConfig } from "@playwright/test";

// Needs a running site: BASE_URL defaults to the local one.
export default defineConfig({
  testDir: "e2e",
  fullyParallel: true,
  timeout: 60_000,
  use: {
    baseURL: process.env.BASE_URL ?? "http://localhost:3200",
    launchOptions: { args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] },
  },
});
