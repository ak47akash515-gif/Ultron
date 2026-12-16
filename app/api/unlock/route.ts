import { guard, jsonResponse } from "@/lib/auth";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Lock screen ke liye: sirf passcode check karta hai, koi API use nahi hota.
export async function POST(req: Request) {
  const bad = await guard(req);
  if (bad) return bad;
  return jsonResponse({ ok: true });
}
