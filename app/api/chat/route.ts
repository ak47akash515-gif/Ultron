import { guard, jsonResponse } from "@/lib/auth";
import { runBrain, FriendlyError, type HistoryItem } from "@/lib/brain";
import { errText } from "@/lib/config";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(req: Request) {
  const bad = await guard(req);
  if (bad) return bad;

  let body: { message?: unknown; history?: unknown; memory?: unknown };
  try {
    body = await req.json();
  } catch {
    return jsonResponse({ error: "Request sahi nahi hai." }, 400);
  }

  const message = typeof body.message === "string" ? body.message.trim().slice(0, 2000) : "";
  if (!message) return jsonResponse({ error: "Message khali hai." }, 400);

  const history: HistoryItem[] = Array.isArray(body.history)
    ? body.history
        .slice(-10)
        .map((h: unknown) => {
          const o = h as { role?: string; text?: unknown };
          return {
            role: o.role === "model" ? ("model" as const) : ("user" as const),
            text: typeof o.text === "string" ? o.text.slice(0, 2000) : "",
          };
        })
        .filter((h) => h.text)
    : [];

  // Gemini ko history hamesha user message se shuru chahiye
  while (history.length && history[0].role === "model") history.shift();

  const memory: string[] = Array.isArray(body.memory)
    ? body.memory
        .slice(0, 50)
        .filter((m: unknown): m is string => typeof m === "string")
        .map((m) => m.slice(0, 200))
    : [];

  try {
    const out = await runBrain({ message, history, memory });
    return jsonResponse(out);
  } catch (e) {
    const msg = e instanceof FriendlyError ? e.message : errText(e);
    return jsonResponse({ error: msg }, 500);
  }
}
