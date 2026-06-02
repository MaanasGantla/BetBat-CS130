// Pure validation for POST /api/v1/markets/:id/vote request bodies.
//
// The endpoint accepts a single field: `outcome` (boolean — true = Agree, false = Disagree).
// Kept as a pure function so it can be unit-tested without spinning up the Firestore emulator.

export type VoteInput = {
  outcome: boolean;
};

export type VoteValidationError = { field: string; message: string };

export type VoteValidationResult =
  | { ok: true; value: VoteInput }
  | { ok: false; errors: VoteValidationError[] };

export function validateVote(body: unknown): VoteValidationResult {
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return {
      ok: false,
      errors: [{ field: "_root", message: "Body must be a JSON object" }],
    };
  }

  const b = body as Record<string, unknown>;
  const errors: VoteValidationError[] = [];

  if (typeof b.outcome !== "boolean") {
    errors.push({
      field: "outcome",
      message: "outcome is required and must be a boolean (true = Agree, false = Disagree)",
    });
  }

  if (errors.length > 0) return { ok: false, errors };

  return {
    ok: true,
    value: { outcome: b.outcome as boolean },
  };
}
