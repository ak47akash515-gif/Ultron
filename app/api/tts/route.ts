import { guard, jsonResponse } from "@/lib/auth";
import { errText } from "@/lib/config";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(req: Request) {
  const bad = await guard(req);
  if (bad) return bad;

  const key = process.env.ELEVENLABS_API_KEY;
  const voice = process.env.ELEVENLABS_VOICE_ID;
  if (!key || !voice) {
    // 501 = browser apni awaaz use karega
    return jsonResponse({ error: "ElevenLabs connected nahi hai." }, 501);
  }

  let text = "";
  try {
    const body = (await req.json()) as { text?: unknown };
    text = typeof body.text === "string" ? body.text.trim().slice(0, 600) : "";
  } catch {
    return jsonResponse({ error: "Request sahi nahi hai." }, 400);
  }
  if (!text) return jsonResponse({ error: "Text khali hai." }, 400);

  try {
    const res = await fetch(
      `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voice)}?output_format=mp3_44100_128`,
      {
        method: "POST",
        headers: { "xi-api-key": key, "content-type": "application/json", accept: "audio/mpeg" },
        body: JSON.stringify({
          text,
          model_id: process.env.ELEVENLABS_MODEL || "eleven_flash_v2_5",
          voice_settings: { stability: 0.45, similarity_boost: 0.75, style: 0.2, speed: 1.05 },
        }),
      },
    );
    if (!res.ok || !res.body) {
      const detail = await res.text().catch(() => "");
      return jsonResponse({ error: `ElevenLabs error ${res.status}`, detail: detail.slice(0, 200) }, 502);
    }
    return new Response(res.body, {
      status: 200,
      headers: { "content-type": "audio/mpeg", "cache-control": "no-store" },
    });
  } catch (e) {
    return jsonResponse({ error: errText(e) }, 502);
  }
}
