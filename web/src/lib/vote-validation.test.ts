import { describe, it, expect } from "vitest";
import { validateVote } from "./vote-validation";

function expectFieldError(result: ReturnType<typeof validateVote>, field: string) {
  expect(result.ok).toBe(false);
  if (result.ok) throw new Error("expected validation failure");
  expect(result.errors.some((e) => e.field === field)).toBe(true);
}

describe("validateVote — root shape", () => {
  it("rejects null body", () => {
    expectFieldError(validateVote(null), "_root");
  });

  it("rejects string body", () => {
    expectFieldError(validateVote("not an object"), "_root");
  });

  it("rejects array body", () => {
    expectFieldError(validateVote([]), "_root");
  });

  it("rejects number body", () => {
    expectFieldError(validateVote(42), "_root");
  });
});

describe("validateVote — outcome", () => {
  it("rejects missing outcome", () => {
    expectFieldError(validateVote({}), "outcome");
  });

  it("rejects string outcome", () => {
    expectFieldError(validateVote({ outcome: "yes" }), "outcome");
  });

  it("rejects number outcome", () => {
    expectFieldError(validateVote({ outcome: 1 }), "outcome");
  });

  it("rejects null outcome", () => {
    expectFieldError(validateVote({ outcome: null }), "outcome");
  });

  it("accepts outcome=true", () => {
    const r = validateVote({ outcome: true });
    expect(r.ok).toBe(true);
    if (!r.ok) throw new Error("expected ok");
    expect(r.value.outcome).toBe(true);
  });

  it("accepts outcome=false", () => {
    const r = validateVote({ outcome: false });
    expect(r.ok).toBe(true);
    if (!r.ok) throw new Error("expected ok");
    expect(r.value.outcome).toBe(false);
  });

  it("ignores extra fields", () => {
    const r = validateVote({ outcome: true, admin: true });
    expect(r.ok).toBe(true);
  });
});
