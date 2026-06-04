import { NextResponse, type NextRequest } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import OpenAI from "openai";
import { getAdminDb } from "@/lib/firebase-admin";
import { AuthError, requireAuth } from "@/lib/auth";

const DAILY_LIMIT = 10;

// simple deterministic hash for cache key — no crypto module needed in edge
function descriptionHash(text: string): string {
  const normalized = text.trim().toLowerCase();
  let h = 0;
  for (let i = 0; i < normalized.length; i++) {
    h = (Math.imul(31, h) + normalized.charCodeAt(i)) | 0;
  }
  return (h >>> 0).toString(16);
}

export async function POST(req: NextRequest) {
  let uid: string;
  try {
    ({ uid } = await requireAuth(req));
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: "Authentication failed" }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Body must be valid JSON" }, { status: 400 });
  }

  if (
    typeof body !== "object" ||
    body === null ||
    Array.isArray(body) ||
    typeof (body as Record<string, unknown>).description !== "string"
  ) {
    return NextResponse.json({ error: "description is required" }, { status: 400 });
  }

  const description = ((body as Record<string, unknown>).description as string).trim();
  if (!description) {
    return NextResponse.json({ error: "description must not be empty" }, { status: 400 });
  }

  // Cap input size before paying for an LLM call. Real bet descriptions are
  // short (a sentence or two); a multi-KB payload is either a copy-paste
  // accident or an abuse attempt to amplify per-call token cost.
  const MAX_DESCRIPTION_LENGTH = 500;
  if (description.length > MAX_DESCRIPTION_LENGTH) {
    return NextResponse.json(
      { error: `description must be at most ${MAX_DESCRIPTION_LENGTH} characters` },
      { status: 400 },
    );
  }

  const db = getAdminDb();
  const userRef = db.collection("users").doc(uid);

  // rate limit: 10 calls per UTC day
  const userSnap = await userRef.get();
  if (userSnap.exists) {
    const data = userSnap.data()!;
    const today = new Date().toISOString().slice(0, 10);
    if (data.aiStructureCallsDate === today && (data.aiStructureCalls as number) >= DAILY_LIMIT) {
      return NextResponse.json(
        { error: "Daily AI structuring limit reached (10/day)" },
        { status: 429 },
      );
    }
  }

  // cache check — same description returns the same structured result
  const hash = descriptionHash(description);
  const cacheRef = db.collection("structuredBets").doc(hash);
  const cacheSnap = await cacheRef.get();
  if (cacheSnap.exists) {
    return NextResponse.json(cacheSnap.data(), { status: 200 });
  }

  if (!process.env.OPENAI_API_KEY) {
    return NextResponse.json(
      { error: "AI unavailable — fill in manually" },
      { status: 503 },
    );
  }

  let result: {
    question: string;
    winCondition: string;
    loseCondition: string;
    deadline: string;
    isFair: boolean;
  };

  try {
    const client = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });

    const defaultDeadline = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000)
      .toISOString()
      .slice(0, 10);

    const response = await Promise.race([
      client.chat.completions.create({
        model: "gpt-4o-mini",
        tools: [
          {
            type: "function",
            function: {
              name: "structure_bet",
              description: "Return a structured bet from a natural-language description",
              parameters: {
                type: "object",
                properties: {
                  question: {
                    type: "string",
                    description: "Short, clear bet title as a yes/no question",
                  },
                  winCondition: {
                    type: "string",
                    description: "Exact condition under which YES wins",
                  },
                  loseCondition: {
                    type: "string",
                    description: "Exact condition under which NO wins",
                  },
                  deadline: {
                    type: "string",
                    description: "ISO 8601 date (YYYY-MM-DD) when the bet closes",
                  },
                  isFair: {
                    type: "boolean",
                    description: "True if the bet is fair and objectively verifiable",
                  },
                },
                required: ["question", "winCondition", "loseCondition", "deadline", "isFair"],
              },
            },
          },
        ],
        tool_choice: { type: "function", function: { name: "structure_bet" } },
        messages: [
          {
            role: "user",
            content: `Structure this bet description into a clear, verifiable yes/no question with explicit win and lose conditions. Description: "${description}"

If no deadline is implied, use ${defaultDeadline} as the deadline (one week from today).`,
          },
        ],
      }),
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error("timeout")), 15000),
      ),
    ]);

    const toolCall = response.choices[0]?.message?.tool_calls?.[0];
    if (!toolCall || toolCall.type !== "function") {
      throw new Error("No function call in response");
    }

    result = JSON.parse(toolCall.function.arguments) as typeof result;
  } catch (err) {
    console.error("[structure] OpenAI error:", err);
    return NextResponse.json(
      { error: "AI unavailable — fill in manually" },
      { status: 503 },
    );
  }

  // write cache and increment rate-limit counter in parallel
  const today = new Date().toISOString().slice(0, 10);
  await Promise.all([
    cacheRef.set(result),
    userRef.set(
      {
        aiStructureCalls: FieldValue.increment(1),
        aiStructureCallsDate: today,
      },
      { merge: true },
    ),
  ]);

  return NextResponse.json(result, { status: 200 });
}
