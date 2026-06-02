import { describe, it, expect } from "vitest";
import { todayKey, decide, dateField, countField } from "./rate-limit";

describe("rate-limit — todayKey", () => {
  it("returns UTC YYYY-MM-DD", () => {
    const d = new Date("2026-06-01T08:30:00Z");
    expect(todayKey(d)).toBe("2026-06-01");
  });

  it("rolls over at UTC midnight, not local", () => {
    // 23:59 UTC on the 1st
    const eve = new Date("2026-06-01T23:59:00Z");
    // 00:01 UTC on the 2nd
    const dawn = new Date("2026-06-02T00:01:00Z");
    expect(todayKey(eve)).toBe("2026-06-01");
    expect(todayKey(dawn)).toBe("2026-06-02");
  });
});

describe("rate-limit — decide", () => {
  const today = "2026-06-01";

  it("allows the first action of the day (no prior state)", () => {
    const r = decide(undefined, undefined, today, 5);
    expect(r.allowed).toBe(true);
    if (!r.allowed) throw new Error("expected allowed");
    expect(r.nextCount).toBe(1);
    expect(r.nextDate).toBe(today);
  });

  it("increments on subsequent same-day actions under the limit", () => {
    const r = decide(today, 3, today, 5);
    expect(r.allowed).toBe(true);
    if (!r.allowed) throw new Error("expected allowed");
    expect(r.nextCount).toBe(4);
  });

  it("denies when same-day count equals the limit", () => {
    const r = decide(today, 5, today, 5);
    expect(r.allowed).toBe(false);
    if (r.allowed) throw new Error("expected denied");
    expect(r.count).toBe(5);
    expect(r.limit).toBe(5);
  });

  it("denies when same-day count exceeds the limit", () => {
    const r = decide(today, 7, today, 5);
    expect(r.allowed).toBe(false);
  });

  it("resets when the persisted date is yesterday", () => {
    const r = decide("2026-05-31", 5, today, 5);
    expect(r.allowed).toBe(true);
    if (!r.allowed) throw new Error("expected allowed");
    expect(r.nextCount).toBe(1);
    expect(r.nextDate).toBe(today);
  });

  it("resets when the persisted date is from any prior day", () => {
    const r = decide("2025-12-15", 1000, today, 5);
    expect(r.allowed).toBe(true);
    if (!r.allowed) throw new Error("expected allowed");
    expect(r.nextCount).toBe(1);
  });

  it("treats missing count as 0 even with matching date", () => {
    const r = decide(today, undefined, today, 5);
    expect(r.allowed).toBe(true);
    if (!r.allowed) throw new Error("expected allowed");
    expect(r.nextCount).toBe(1);
  });
});

describe("rate-limit — field names", () => {
  it("produces stable field names from an action key", () => {
    expect(dateField("marketCreate")).toBe("marketCreateDate");
    expect(countField("marketCreate")).toBe("marketCreateCount");
  });
});
