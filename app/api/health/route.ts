import { GoogleGenAI } from "@google/genai";
import { guard, jsonResponse } from "@/lib/auth";
import { cfg, errText, type CheckStatus } from "@/lib/config";
import { friendlyGeminiError } from "@/lib/brain";
import { getCalendar } from "@/lib/calendar";
import { getYouTube } from "@/lib/youtube";
import { marketCheck } from "@/lib/market";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

interface Check {
  name: string;
  status: CheckStatus;
  detail: string;
}

async function geminiCheck(): Promise<Check> {
  const key = process.env.GEMINI_API_KEY;
  if (!key) return { name: "Gemini", status: "error", detail: "GEMINI_API_KEY set nahi hai (ye zaroori hai)." };
  const { model } = cfg();
  try {
    const ai = new GoogleGenAI({ apiKey: key });
    await ai.models.generateContent({
      model,
      contents: "Reply with the single word: ok",
      config: { maxOutputTokens: 64 },
    });
    return { name: "Gemini", status: "ok", detail: `Chal raha hai (model: ${model}).` };
  } catch (e) {
    return { name: "Gemini", status: "error", detail: friendlyGeminiError(e) };
  }
}

async function elevenCheck(): Promise<Check> {
  const key = process.env.ELEVENLABS_API_KEY;
  const voice = process.env.ELEVENLABS_VOICE_ID;
  if (!key || !voice) {
    return { name: "ElevenLabs", status: "off", detail: "Connected nahi hai. Browser ki apni awaaz use hogi." };
  }
  try {
    const res = await fetch(`https://api.elevenlabs.io/v1/voices/${encodeURIComponent(voice)}`, {
      headers: { "xi-api-key": key },
    });
    if (res.ok) return { name: "ElevenLabs", status: "ok", detail: "Voice mil gayi, awaaz chalu hai." };
    if (res.status === 401) {
      return {
        name: "ElevenLabs",
        status: "error",
        detail: "Key galat hai, ya key ko voices_read permission nahi hai. Key check karo.",
      };
    }
    if (res.status === 404 || res.status === 422) {
      return { name: "ElevenLabs", status: "error", detail: "ELEVENLABS_VOICE_ID galat hai." };
    }
    return { name: "ElevenLabs", status: "error", detail: `ElevenLabs ne error diya (${res.status}).` };
  } catch (e) {
    return { name: "ElevenLabs", status: "error", detail: errText(e) };
  }
}

export async function POST(req: Request) {
  const bad = await guard(req);
  if (bad) return bad;

  const [gem, el, yt, cal, mk] = await Promise.all([
    geminiCheck(),
    elevenCheck(),
    getYouTube(),
    getCalendar(),
    marketCheck(),
  ]);

  const checks: Check[] = [
    gem,
    el,
    {
      name: "YouTube",
      status: yt.status,
      detail: yt.status === "ok" ? "Channel ka data aa raha hai." : yt.text.replace(/^(NOT CONNECTED|ERROR): ?/, ""),
    },
    {
      name: "Calendar",
      status: cal.status,
      detail: cal.status === "ok" ? "Calendar padh liya." : cal.text.replace(/^(NOT CONNECTED|ERROR): ?/, ""),
    },
    { name: "Market news", status: mk.status, detail: mk.detail },
  ];

  return jsonResponse({ checks });
}
