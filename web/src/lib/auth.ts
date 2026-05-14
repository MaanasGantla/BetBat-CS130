import type { NextRequest } from "next/server";
import { getAdminAuth } from "./firebase-admin";

// Server-side authentication helper for Next.js API routes.
//
// Pattern: every protected route calls `requireAuth(req)` first. On success it
// returns the verified user's UID. On failure it throws AuthError, which the
// route handler converts into an HTTP 401 response.
//
// This satisfies the design doc's Security Quality Attribute Scenario:
// "Unauthenticated request to POST /markets/:id/bets — Rejected with HTTP 401;
//  no state changes."

export class AuthError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
    this.name = "AuthError";
  }
}

export async function requireAuth(req: NextRequest): Promise<{ uid: string }> {
  const header = req.headers.get("authorization");
  if (!header || !header.toLowerCase().startsWith("bearer ")) {
    throw new AuthError(401, "Missing or malformed Authorization header");
  }

  const token = header.slice("bearer ".length).trim();
  if (!token) {
    throw new AuthError(401, "Empty bearer token");
  }

  try {
    const decoded = await getAdminAuth().verifyIdToken(token);
    return { uid: decoded.uid };
  } catch {
    throw new AuthError(401, "Invalid or expired token");
  }
}
