import { defineConfig, devices } from "@playwright/test";

// Playwright config for BetBat E2E.
//
// Tests assume:
//   • Firebase emulators (firestore + auth) are running on default ports
//   • Next.js dev server is up at http://localhost:3000 with
//     NEXT_PUBLIC_USE_FIREBASE_EMULATOR=true + ALLOW_SHORT_DEADLINES=true
//   • The seed script has populated demo users/groups/markets
//
// In CI, the e2e job sets up all of the above before running this config.

export default defineConfig({
  testDir: "./tests/e2e",
  fullyParallel: false, // tests share emulator state; serialize to avoid races
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: 1,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: process.env.PLAYWRIGHT_BASE_URL ?? "http://localhost:3000",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
  ],
});
