import { ValidationError } from "./market-validation";

export type BetInput = {
  amount: number;
  outcome: boolean;
};

export type BetValidationResult =
  | { ok: true; value: BetInput }
  | { ok: false; errors: ValidationError[] };

export function validateBet(body: unknown): BetValidationResult {
  if (typeof body !== "object" || body === null) {
    return {
      ok: false,
      errors: [{ field: "_root", message: "Body must be a JSON object" }],
    };
  }
  const b = body as Record<string, unknown>;
  const errors: ValidationError[] = [];
  if (typeof b.amount !== "number" || !Number.isInteger(b.amount)) {
    errors.push({
      field: "amount",
      message: "amount is required and must be an integer",
    });
  } else if (b.amount <= 0) {
    errors.push({
      field: "amount",
      message: "Bet amount must be greater than zero",
    });
  }
  if (typeof b.outcome !== "boolean") {
    errors.push({
      field: "outcome",
      message: "outcome is required and must be a boolean",
    });
  }
  if (errors.length > 0) return { ok: false, errors };
  return {
    ok: true,
    value: { amount: b.amount as number, outcome: b.outcome as boolean },
  };
}
