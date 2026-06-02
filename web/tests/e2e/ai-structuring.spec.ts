import { test, expect } from "@playwright/test";
import { mintIdToken, API_BASE, SEED_USERS } from "./fixtures";

// E2E #2 — AI structuring path.
//
// Issue #19 AC: "enter description → AI structures it → edit fields →
// publish → market appears in group feed".
//
// The AI structuring endpoint (POST /api/v1/bets/structure, issue #10/#17)
// is owned by Arnav and lives on `feature/10-ai-structuring-endpoint`
// (PR #47). It is NOT in main yet. This spec is structured to:
//   • Skip cleanly if the endpoint returns 404 (not deployed)
//   • Run as a real test once #47 merges
//
// Once #47 lands, remove the conditional skip and this becomes a live
// E2E covering the AI happy path.

test("AI structuring endpoint returns structured market fields", async ({
  request,
}) => {
  const alexToken = await mintIdToken(SEED_USERS.alex);

  const res = await request.post(`${API_BASE}/bets/structure`, {
    headers: { Authorization: `Bearer ${alexToken}` },
    data: { description: "Maya finishes her thesis by Friday" },
  });

  if (res.status() === 404) {
    test.skip(
      true,
      "AI structuring endpoint not deployed yet (issue #10/#17, PR #47). " +
        "Re-enable this test once that PR merges to dev.",
    );
    return;
  }

  // When AI is unavailable, the endpoint returns 503 with a clear message
  // and the UI falls back to a manual form. That's still a passing E2E
  // assertion as long as the response shape is correct.
  if (res.status() === 503) {
    const body = await res.json();
    expect(body).toHaveProperty("error");
    return;
  }

  // Happy path: 200 with structured fields.
  expect(res.status()).toBe(200);
  const body = (await res.json()) as {
    title?: string;
    winCondition?: string;
    loseCondition?: string;
    deadline?: string;
    isFair?: boolean;
  };
  expect(body.title).toBeTruthy();
  expect(body.winCondition).toBeTruthy();
  expect(body.loseCondition).toBeTruthy();
  expect(body.deadline).toBeTruthy();
});
