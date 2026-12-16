import { guard, jsonResponse } from "@/lib/auth";
import { runBrain, BRIEFING_PROMPT, FriendlyError } from "@/lib/brain";
import { errText } from "@/lib/config";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(req: Request) {
  const bad = await guard(req);
  if (bad) return bad;

  let memory: string[] = [];
  try {
    const body = (await req.json()) as { memory?: unknown };
    if (Array.isArray(body.memory)) {
      memory = body.memory
        .slice(0, 50)
        .filter((m: unknown): m is string => typeof m === "string")
        .map((m) => m.slice(0, 200));
    }
  } catch {
    // body optional
  }

  try {
    const out = await runBrain({ message: BRIEFING_PROMPT, memory, briefing: true });
    return jsonResponse(out);
  } catch (e) {
    const msg = e instanceof FriendlyError ? e.message : errText(e);
    return jsonResponse({ error: msg }, 500);
  }
}
