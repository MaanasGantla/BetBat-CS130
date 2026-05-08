import { defineConfig } from "vitest/config";
import path from "node:path";

export default defineConfig({
  test: {
    // Default to Node environment (fast, no DOM). Individual React component
    // tests can opt into jsdom via a docblock pragma at the top of the file:
    //   /** @vitest-environment jsdom */
    environment: "node",
    setupFiles: ["./vitest.setup.ts"],
    globals: true,
    include: ["src/**/*.{test,spec}.{ts,tsx}"],
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
});
