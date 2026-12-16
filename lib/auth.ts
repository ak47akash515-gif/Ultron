import crypto from "crypto";

function sha(s: string): Buffer {
  return crypto.createHash("sha256").update(s).digest();
}

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

export function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8" },
  });
}

/**
 * Har API route yahi check chalati hai.
 * null return = passcode sahi. Warna ek error Response return hota hai.
 * Dono passcode pehle hash hote hain, taaki length alag hone par timingSafeEqual crash na kare.
 */
export async function guard(req: Request): Promise<Response | null> {
  const expected = process.env.ULTRON_PASSCODE;
  if (!expected) {
    return jsonResponse(
      { error: "Server pe ULTRON_PASSCODE set nahi hai. .env.local ya Vercel settings mein daalo." },
      500,
    );
  }
  const given = req.headers.get("x-ultron-passcode") ?? "";
  const ok = crypto.timingSafeEqual(sha(given), sha(expected));
  if (!ok) {
    await sleep(1000); // brute-force slowdown
    return jsonResponse({ error: "Galat passcode." }, 401);
  }
  return null;
}
