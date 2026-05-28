import { describe, it, expect } from "vitest";
import { validateBet } from "./bet-validation";

function expectFieldError(result: ReturnType<typeof validateBet>, field: string) {
  expect(result.ok).toBe(false);
  if (result.ok) throw new Error("expected validation failure");
  expect(result.errors.some((e) => e.field === field)).toBe(true);
}

describe("validateBet — root shape", () => {
  it("rejects null body", () => {
    const r = validateBet(null);
    expectFieldError(r, "_root");
  });

  it("rejects string body", () => {
    const r = validateBet("not an object");
    expectFieldError(r, "_root");
  });
});

describe("validateBet — amount", () => {
  it("rejects missing amount", () => {
    const r = validateBet({ outcome: true });
    expectFieldError(r, "amount");
  });

  it("rejects non-number amount", () => {
    const r = validateBet({ amount: "100", outcome: true });
    expectFieldError(r, "amount");
  });

  it("rejects fractional amount", () => {
    const r = validateBet({ amount: 99.5, outcome: true });
    expectFieldError(r, "amount");
  });

  it("rejects zero amount", () => {
    const r = validateBet({ amount: 0, outcome: true });
    expectFieldError(r, "amount");
  });

  it("rejects negative amount", () => {
    const r = validateBet({ amount: -10, outcome: true });
    expectFieldError(r, "amount");
  });

  it("accepts positive integer amount", () => {
    const r = validateBet({ amount: 1, outcome: true });
    expect(r.ok).toBe(true);
  });
});

describe("validateBet — outcome", () => {
  it("rejects missing outcome", () => {
    const r = validateBet({ amount: 100 });
    expectFieldError(r, "outcome");
  });

  it("rejects non-boolean outcome", () => {
    const r = validateBet({ amount: 100, outcome: "yes" });
    expectFieldError(r, "outcome");
  });

  it("accepts outcome=true", () => {
    const r = validateBet({ amount: 100, outcome: true });
    expect(r.ok).toBe(true);
    if (!r.ok) throw new Error("expected ok");
    expect(r.value.outcome).toBe(true);
  });

  it("accepts outcome=false", () => {
    const r = validateBet({ amount: 100, outcome: false });
    expect(r.ok).toBe(true);
    if (!r.ok) throw new Error("expected ok");
    expect(r.value.outcome).toBe(false);
  });
});

describe("validateBet — multiple errors", () => {
  it("returns all errors at once", () => {
    const r = validateBet({ amount: -5, outcome: "bad" });
    expect(r.ok).toBe(false);
    if (r.ok) throw new Error("expected failure");
    expect(r.errors.length).toBe(2);
  });
});