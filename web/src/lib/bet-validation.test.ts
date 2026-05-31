import { describe, it, expect } from "vitest";
import { validateBetCreate, payoutPreview, type BetValidationResult } from "./bet-validation";

function validBody(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return { outcome: true, amount: 50, ...overrides };
}

function expectFieldError(result: BetValidationResult, field: string) {
  expect(result.ok).toBe(false);
  if (result.ok) throw new Error("expected validation failure");
  expect(result.errors.some((e) => e.field === field)).toBe(true);
}

describe("validateBetCreate — root shape", () => {
  it("rejects null body", () => {
    expectFieldError(validateBetCreate(null), "_root");
  });

  it("rejects string body", () => {
    expectFieldError(validateBetCreate("bet"), "_root");
  });

  it("rejects array body", () => {
    expectFieldError(validateBetCreate([]), "_root");
  });

  it("accepts a valid YES bet", () => {
    const r = validateBetCreate(validBody());
    expect(r.ok).toBe(true);
    if (!r.ok) throw new Error("expected ok");
    expect(r.value.outcome).toBe(true);
    expect(r.value.amount).toBe(50);
  });

  it("accepts a valid NO bet", () => {
    const r = validateBetCreate(validBody({ outcome: false }));
    expect(r.ok).toBe(true);
    if (!r.ok) throw new Error("expected ok");
    expect(r.value.outcome).toBe(false);
  });
});

describe("validateBetCreate — outcome", () => {
  it("rejects missing outcome", () => {
    const body = validBody();
    delete body.outcome;
    expectFieldError(validateBetCreate(body), "outcome");
  });

  it("rejects string outcome", () => {
    expectFieldError(validateBetCreate(validBody({ outcome: "yes" })), "outcome");
  });

  it("rejects numeric outcome", () => {
    expectFieldError(validateBetCreate(validBody({ outcome: 1 })), "outcome");
  });

  it("accepts true", () => {
    const r = validateBetCreate(validBody({ outcome: true }));
    expect(r.ok).toBe(true);
  });

  it("accepts false", () => {
    const r = validateBetCreate(validBody({ outcome: false }));
    expect(r.ok).toBe(true);
  });
});

describe("validateBetCreate — amount", () => {
  it("rejects missing amount", () => {
    const body = validBody();
    delete body.amount;
    expectFieldError(validateBetCreate(body), "amount");
  });

  it("rejects string amount", () => {
    expectFieldError(validateBetCreate(validBody({ amount: "50" })), "amount");
  });

  it("rejects fractional amount", () => {
    expectFieldError(validateBetCreate(validBody({ amount: 1.5 })), "amount");
  });

  it("rejects zero", () => {
    expectFieldError(validateBetCreate(validBody({ amount: 0 })), "amount");
  });

  it("rejects negative", () => {
    expectFieldError(validateBetCreate(validBody({ amount: -10 })), "amount");
  });

  it("rejects amount over 100,000", () => {
    expectFieldError(validateBetCreate(validBody({ amount: 100_001 })), "amount");
  });

  it("accepts 1 (minimum)", () => {
    expect(validateBetCreate(validBody({ amount: 1 })).ok).toBe(true);
  });

  it("accepts 100,000 (cap)", () => {
    expect(validateBetCreate(validBody({ amount: 100_000 })).ok).toBe(true);
  });
});

describe("validateBetCreate — multiple errors", () => {
  it("returns all errors at once", () => {
    const r = validateBetCreate({ outcome: "yes", amount: -5 });
    expect(r.ok).toBe(false);
    if (r.ok) throw new Error("expected failure");
    expect(r.errors.length).toBe(2);
  });
});

describe("payoutPreview", () => {
  it("50 stake into empty pool — wins everything", () => {
    // (50 / (0+50)) * (0+50) = 50
    expect(payoutPreview(50, 0, 0)).toBe(50);
  });

  it("stake equals current win pool — doubles payout roughly", () => {
    // (100 / (100+100)) * (200+100) = 0.5 * 300 = 150
    expect(payoutPreview(100, 100, 200)).toBe(150);
  });

  it("small stake into large pool — near proportional payout", () => {
    // (10 / (990+10)) * (2000+10) = 0.01 * 2010 = 20.1 → 20
    expect(payoutPreview(10, 990, 2000)).toBe(20);
  });

  it("payout is always >= stake (bettor never loses coins on a win)", () => {
    expect(payoutPreview(50, 50, 100)).toBeGreaterThanOrEqual(50);
  });

  it("larger stake yields larger payout from the same pool", () => {
    const small = payoutPreview(10, 100, 200);
    const large = payoutPreview(50, 100, 200);
    expect(large).toBeGreaterThan(small);
  });
});
