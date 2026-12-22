import { existsSync } from "node:fs";
import type { NextConfig } from "next";

// Local development shares the .env in the repository root. Production sets real variables.
if (process.env.NODE_ENV === "development" && existsSync("../.env")) process.loadEnvFile("../.env");

const nextConfig: NextConfig = {
  output: "standalone",
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
