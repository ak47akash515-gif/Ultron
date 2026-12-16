import { makeCache, errText, type CheckStatus } from "./config";

const URL_RSS =
  "https://news.google.com/rss/search?q=Sensex+Nifty+stock+market+today&hl=en-IN&gl=IN&ceid=IN:en";

const cache = makeCache<string[]>(15 * 60 * 1000);

function decode(s: string): string {
  return s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&nbsp;/g, " ")
    .trim();
}

export async function getMarketHeadlines(): Promise<string[]> {
  const hit = cache.get();
  if (hit) return hit;
  try {
    const res = await fetch(URL_RSS, { cache: "no-store" });
    if (!res.ok) return [];
    const xml = await res.text();
    const items = xml.match(/<item>[\s\S]*?<\/item>/g) ?? [];
    const titles: string[] = [];
    for (const it of items) {
      const m = it.match(/<title>([\s\S]*?)<\/title>/);
      if (m) titles.push(decode(m[1]));
      if (titles.length >= 8) break;
    }
    cache.set(titles);
    return titles;
  } catch {
    return [];
  }
}

export async function marketCheck(): Promise<{ status: CheckStatus; detail: string }> {
  try {
    const t = await getMarketHeadlines();
    if (t.length > 0) return { status: "ok", detail: `${t.length} headlines mil gayi (koi key nahi chahiye).` };
    return { status: "error", detail: "Google News se headlines nahi aayi, thodi der baad try karo." };
  } catch (e) {
    return { status: "error", detail: errText(e) };
  }
}
