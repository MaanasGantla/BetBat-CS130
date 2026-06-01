import { describe, it, expect } from "vitest";
import {
  validateMarketCreate,
  splitOpeningStake,
  calculatePayout,
  type ValidationResult,
} from "./market-validation";

// One day in milliseconds; used to build "future" deadlines that won't go stale.
const ONE_DAY = 24 * 60 * 60 * 1000;

function futureISODate(daysFromNow = 1): string {
  return new Date(Date.now() + daysFromNow * ONE_DAY).toISOString();
}

function validBody(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    groupId: "group-abc",
    question: "Mike can't eat the whole pizza",
    winCondition: "Mike eats every slice before the group leaves",
    loseCondition: "At least one slice remains when the group leaves",
    deadline: futureISODate(),
    openingStake: 100,
    creatorOutcome: true,
    ...overrides,
  };
}

function expectFieldError(result: ValidationResult, field: string) {
  expect(result.ok).toBe(false);
  if (result.ok) throw new Error("expected validation failure");
  expect(result.errors.some((e) => e.field === field)).toBe(true);
}

describe("validateMarketCreate — root shape", () => {
  it("rejects null body", () => {
    const r = validateMarketCreate(null);
    expectFieldError(r, "_root");
  });

  it("rejects string body", () => {
    const r = validateMarketCreate("not an object");
    expectFieldError(r, "_root");
  });

  it("rejects number body", () => {
    const r = validateMarketCreate(42);
    expectFieldError(r, "_root");
  });

  it("accepts a fully valid body", () => {
    const r = validateMarketCreate(validBody());
    expect(r.ok).toBe(true);
    if (!r.ok) throw new Error("expected ok");
    expect(r.value.groupId).toBe("group-abc");
    expect(r.value.creatorOutcome).toBe(true);
    expect(r.value.deadlineDate).toBeInstanceOf(Date);
  });
});

describe("validateMarketCreate — required string fields", () => {
  const fields = ["groupId", "question", "winCondition", "loseCondition"] as const;

  for (const field of fields) {
    it(`rejects missing ${field}`, () => {
      const body = validBody();
      delete body[field];
      expectFieldError(validateMarketCreate(body), field);
    });

    it(`rejects empty ${field}`, () => {
      expectFieldError(validateMarketCreate(validBody({ [field]: "" })), field);
    });

    it(`rejects whitespace-only ${field}`, () => {
      expectFieldError(validateMarketCreate(validBody({ [field]: "   " })), field);
    });

    it(`rejects non-string ${field}`, () => {
      expectFieldError(validateMarketCreate(validBody({ [field]: 123 })), field);
    });

    it(`rejects ${field} longer than 280 chars`, () => {
      expectFieldError(
        validateMarketCreate(validBody({ [field]: "a".repeat(281) })),
        field,
      );
    });

    it(`accepts ${field} at exactly 280 chars`, () => {
      const r = validateMarketCreate(validBody({ [field]: "a".repeat(280) }));
      expect(r.ok).toBe(true);
    });
  }

  it("trims whitespace from accepted string fields", () => {
    const r = validateMarketCreate(validBody({ question: "  trimmed question  " }));
    expect(r.ok).toBe(true);
    if (!r.ok) throw new Error("expected ok");
    expect(r.value.question).toBe("trimmed question");
  });
});

describe("validateMarketCreate — deadline", () => {
  it("rejects missing deadline", () => {
    const body = validBody();
    delete body.deadline;
    expectFieldError(validateMarketCreate(body), "deadline");
  });

  it("rejects non-string deadline", () => {
    expectFieldError(validateMarketCreate(validBody({ deadline: 12345 })), "deadline");
  });

  it("rejects malformed date string", () => {
    expectFieldError(
      validateMarketCreate(validBody({ deadline: "not-a-real-date" })),
      "deadline",
    );
  });

  it("rejects deadline in the past", () => {
    const past = new Date(Date.now() - ONE_DAY).toISOString();
    expectFieldError(validateMarketCreate(validBody({ deadline: past })), "deadline");
  });

  it("rejects deadline equal to now", () => {
    const justNow = new Date(Date.now() - 1).toISOString();
    expectFieldError(validateMarketCreate(validBody({ deadline: justNow })), "deadline");
  });

  it("accepts deadline 1 day in the future", () => {
    const r = validateMarketCreate(validBody({ deadline: futureISODate(1) }));
    expect(r.ok).toBe(true);
  });

  it("returns parsed deadlineDate alongside the original ISO string", () => {
    const iso = futureISODate(7);
    const r = validateMarketCreate(validBody({ deadline: iso }));
    expect(r.ok).toBe(true);
    if (!r.ok) throw new Error("expected ok");
    expect(r.value.deadline).toBe(iso);
    expect(r.value.deadlineDate.toISOString()).toBe(iso);
  });

  it("rejects deadline less than 1 hour in the future by default", () => {
    const soon = new Date(Date.now() + 30 * 60 * 1000).toISOString(); // 30 min
    expectFieldError(validateMarketCreate(validBody({ deadline: soon })), "deadline");
  });

  it("rejects deadline 30 seconds in the future by default", () => {
    const veryShort = new Date(Date.now() + 30 * 1000).toISOString();
    expectFieldError(validateMarketCreate(validBody({ deadline: veryShort })), "deadline");
  });

  it("accepts a 30-second deadline when allowShortDeadlines is true (demo mode)", () => {
    const veryShort = new Date(Date.now() + 30 * 1000).toISOString();
    const r = validateMarketCreate(validBody({ deadline: veryShort }), {
      allowShortDeadlines: true,
    });
    expect(r.ok).toBe(true);
  });

  it("still rejects past deadlines even with allowShortDeadlines", () => {
    const past = new Date(Date.now() - 1000).toISOString();
    expectFieldError(
      validateMarketCreate(validBody({ deadline: past }), { allowShortDeadlines: true }),
      "deadline",
    );
  });
});

describe("validateMarketCreate — openingStake", () => {
  it("rejects missing openingStake", () => {
    const body = validBody();
    delete body.openingStake;
    expectFieldError(validateMarketCreate(body), "openingStake");
  });

  it("rejects non-number openingStake", () => {
    expectFieldError(
      validateMarketCreate(validBody({ openingStake: "100" })),
      "openingStake",
    );
  });

  it("rejects fractional openingStake", () => {
    expectFieldError(
      validateMarketCreate(validBody({ openingStake: 99.5 })),
      "openingStake",
    );
  });

  it("rejects zero openingStake", () => {
    expectFieldError(validateMarketCreate(validBody({ openingStake: 0 })), "openingStake");
  });

  it("rejects negative openingStake", () => {
    expectFieldError(
      validateMarketCreate(validBody({ openingStake: -50 })),
      "openingStake",
    );
  });

  it("rejects openingStake exceeding the per-market cap", () => {
    expectFieldError(
      validateMarketCreate(validBody({ openingStake: 100_001 })),
      "openingStake",
    );
  });

  it("accepts openingStake of 1 (minimum)", () => {
    const r = validateMarketCreate(validBody({ openingStake: 1 }));
    expect(r.ok).toBe(true);
  });

  it("accepts openingStake at the cap (100,000)", () => {
    const r = validateMarketCreate(validBody({ openingStake: 100_000 }));
    expect(r.ok).toBe(true);
  });
});

describe("validateMarketCreate — creatorOutcome", () => {
  it("rejects missing creatorOutcome", () => {
    const body = validBody();
    delete body.creatorOutcome;
    expectFieldError(validateMarketCreate(body), "creatorOutcome");
  });

  it("rejects string creatorOutcome", () => {
    expectFieldError(
      validateMarketCreate(validBody({ creatorOutcome: "yes" })),
      "creatorOutcome",
    );
  });

  it("rejects number creatorOutcome", () => {
    expectFieldError(
      validateMarketCreate(validBody({ creatorOutcome: 1 })),
      "creatorOutcome",
    );
  });

  it("accepts creatorOutcome=true (YES)", () => {
    const r = validateMarketCreate(validBody({ creatorOutcome: true }));
    expect(r.ok).toBe(true);
    if (!r.ok) throw new Error("expected ok");
    expect(r.value.creatorOutcome).toBe(true);
  });

  it("accepts creatorOutcome=false (NO)", () => {
    const r = validateMarketCreate(validBody({ creatorOutcome: false }));
    expect(r.ok).toBe(true);
    if (!r.ok) throw new Error("expected ok");
    expect(r.value.creatorOutcome).toBe(false);
  });
});

describe("validateMarketCreate — multiple errors", () => {
  it("returns all errors at once, not just the first", () => {
    const r = validateMarketCreate({
      groupId: "",
      question: "",
      winCondition: "",
      loseCondition: "",
      deadline: "garbage",
      openingStake: -1,
      creatorOutcome: "not-a-bool",
    });
    expect(r.ok).toBe(false);
    if (r.ok) throw new Error("expected failure");
    // 4 string fields + deadline + openingStake + creatorOutcome = 7 errors
    expect(r.errors.length).toBe(7);
  });
});

describe("splitOpeningStake — interpretation B (outcome provided)", () => {
  it("YES outcome: full stake to yesPool, noPool=0", () => {
    expect(splitOpeningStake(100, true)).toEqual({ yesPool: 100, noPool: 0 });
  });

  it("NO outcome: full stake to noPool, yesPool=0", () => {
    expect(splitOpeningStake(100, false)).toEqual({ yesPool: 0, noPool: 100 });
  });

  it("conserves the total: yesPool + noPool == stake (YES)", () => {
    for (const stake of [1, 7, 100, 999, 100_000]) {
      const { yesPool, noPool } = splitOpeningStake(stake, true);
      expect(yesPool + noPool).toBe(stake);
    }
  });

  it("conserves the total: yesPool + noPool == stake (NO)", () => {
    for (const stake of [1, 7, 100, 999, 100_000]) {
      const { yesPool, noPool } = splitOpeningStake(stake, false);
      expect(yesPool + noPool).toBe(stake);
    }
  });

  it("minimum stake (1) — single coin to chosen pool only", () => {
    expect(splitOpeningStake(1, true)).toEqual({ yesPool: 1, noPool: 0 });
    expect(splitOpeningStake(1, false)).toEqual({ yesPool: 0, noPool: 1 });
  });
});

describe("splitOpeningStake — interpretation A (outcome omitted, scaffolding)", () => {
  it("splits an even stake exactly 50/50", () => {
    expect(splitOpeningStake(100)).toEqual({ yesPool: 50, noPool: 50 });
  });

  it("splits an odd stake with the extra coin going to noPool", () => {
    expect(splitOpeningStake(101)).toEqual({ yesPool: 50, noPool: 51 });
  });

  it("conserves the total: yesPool + noPool == stake (no outcome)", () => {
    for (const stake of [1, 2, 7, 100, 999, 100_000]) {
      const { yesPool, noPool } = splitOpeningStake(stake);
      expect(yesPool + noPool).toBe(stake);
    }
  });

  it("minimum stake (1) — single coin to noPool by convention", () => {
    expect(splitOpeningStake(1)).toEqual({ yesPool: 0, noPool: 1 });
  });
});

describe("calculatePayout", () => {
  it("calculates basic proportional payout correctly", () => {
    // 50 stake out of 100 winning pool, total pool is 300.
    // Payout should be (50/100) * 300 = 150
    expect(calculatePayout(50, 100, 300)).toBe(150);
  });

  it("handles winning pool of 0 by refunding stake", () => {
    expect(calculatePayout(50, 0, 100)).toBe(50);
    expect(calculatePayout(50, -10, 100)).toBe(50);
  });

  it("floors fractional payouts to prevent printing money", () => {
    // 33 stake out of 100 winning pool, total pool is 1000.
    // Payout should be (33/100) * 1000 = 330.
    // What if it's (33/100) * 1001 = 330.33? Should be floored to 330.
    expect(calculatePayout(33, 100, 1001)).toBe(330);
  });

  it("pays out exactly total pool when stake equals winning pool", () => {
    expect(calculatePayout(100, 100, 500)).toBe(500);
  });
});
