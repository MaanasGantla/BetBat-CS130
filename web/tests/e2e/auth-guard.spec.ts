import { test, expect } from "@playwright/test";

// E2E #4 — Auth guard.
// Per design doc §3 + issue #19 AC: "unauthenticated request to /app
// redirects to /auth".

test.describe("Auth guard", () => {
  test("unauthenticated visit to /app redirects to /auth", async ({ page }) => {
    await page.goto("/app");
    await page.waitForURL(/\/auth/, { timeout: 10_000 });
    expect(page.url()).toContain("/auth");
  });

  test("unauthenticated visit to /app/profile redirects to /auth", async ({ page }) => {
    await page.goto("/app/profile");
    await page.waitForURL(/\/auth/, { timeout: 10_000 });
    expect(page.url()).toContain("/auth");
  });

  test("auth page renders the Google sign-in button when unauthenticated", async ({ page }) => {
    await page.goto("/auth");
    await expect(page.getByRole("button", { name: /continue with google/i })).toBeVisible();
  });

  test("landing page redirects unauthenticated users to /auth", async ({ page }) => {
    // The landing page (/) is configured to redirect straight to /auth via
    // next/navigation `redirect()` — no marketing page on the public route.
    // This is the intentional behavior since PR #76 (dark theme + UX pass).
    await page.goto("/");
    await page.waitForURL(/\/auth/, { timeout: 10_000 });
    expect(page.url()).toContain("/auth");
  });
});
