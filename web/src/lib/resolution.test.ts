import { describe, it, expect } from "vitest";
import { supermajorityThreshold, supermajorityReached, calculatePayout } from "./resolution";

describe("supermajorityThreshold", () => {
  it("rounds up: 3 members → 2 votes needed", () => {
    expect(supermajorityThreshold(3)).toBe(2);
  });

  it("rounds up: 4 members → 3 votes needed", () => {
    expect(supermajorityThreshold(4)).toBe(3);
  });

  it("exact two-thirds: 6 members → 4 votes needed", () => {
    expect(supermajorityThreshold(6)).toBe(4);
  });

  it("10 members → 7 votes needed", () => {
    expect(supermajorityThreshold(10)).toBe(7);
  });

  it("1 member → 1 vote needed (minimum)", () => {
    expect(supermajorityThreshold(1)).toBe(1);
  });
});

describe("supermajorityReached", () => {
  it("just below threshold — false", () => {
    expect(supermajorityReached(1, 3)).toBe(false);
  });

  it("exactly at threshold — true", () => {
    expect(supermajorityReached(2, 3)).toBe(true);
  });

  it("above threshold — true", () => {
    expect(supermajorityReached(3, 3)).toBe(true);
  });

  it("0 votes out of 10 — false", () => {
    expect(supermajorityReached(0, 10)).toBe(false);
  });

  it("all 10 vote — true", () => {
    expect(supermajorityReached(10, 10)).toBe(true);
  });
});

describe("calculatePayout", () => {
  it("single winner takes entire pool", () => {
    // 100 stake, 100 winning pool, 200 total → floor(1.0 * 200) = 200
    expect(calculatePayout(100, 100, 200)).toBe(200);
  });

  it("two equal winners split the pool", () => {
    // 50 stake, 100 winning pool, 200 total → floor(0.5 * 200) = 100
    expect(calculatePayout(50, 100, 200)).toBe(100);
  });

  it("proportional payout for unequal stakes", () => {
    // 25 stake, 100 winning pool, 200 total → floor(0.25 * 200) = 50
    expect(calculatePayout(25, 100, 200)).toBe(50);
  });

  it("floors fractional payouts", () => {
    // 1 stake, 3 winning pool, 10 total → floor(0.333 * 10) = 3
    expect(calculatePayout(1, 3, 10)).toBe(3);
  });

  it("winning pool of 0 returns 0 (no winning side)", () => {
    expect(calculatePayout(100, 0, 100)).toBe(0);
  });

  it("total equals winning pool (no opposing bets) — winner gets total", () => {
    expect(calculatePayout(100, 100, 100)).toBe(100);
  });
});
