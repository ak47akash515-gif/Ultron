// Chhoti si settings file: sab env variables yahin se padhe jaate hain.

export function cfg() {
  return {
    owner: process.env.OWNER_NAME || "Boss",
    tz: process.env.TIME_ZONE || "Asia/Kolkata",
    model: process.env.GEMINI_MODEL || "gemini-3.5-flash-lite",
  };
}

export type CheckStatus = "ok" | "off" | "error";

export function errText(e: unknown): string {
  if (e instanceof Error) return e.message;
  return String(e);
}

// Ek simple memory cache (server instance ke andar)
export function makeCache<T>(ttlMs: number) {
  let box: { at: number; value: T } | null = null;
  return {
    get(): T | null {
      if (box && Date.now() - box.at < ttlMs) return box.value;
      return null;
    },
    set(value: T) {
      box = { at: Date.now(), value };
    },
  };
}
