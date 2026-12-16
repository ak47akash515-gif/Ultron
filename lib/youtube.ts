import { makeCache, errText, type CheckStatus } from "./config";

const cache = makeCache<string>(10 * 60 * 1000);

const NOT_CONNECTED = "NOT CONNECTED: YOUTUBE_API_KEY ya YOUTUBE_HANDLE set nahi hai.";

type YtJson = {
  error?: { message?: string; code?: number };
  items?: Array<Record<string, any>>; // eslint-disable-line @typescript-eslint/no-explicit-any
};

async function yt(path: string, params: Record<string, string>, key: string): Promise<YtJson> {
  const qs = new URLSearchParams({ ...params, key }).toString();
  const res = await fetch(`https://www.googleapis.com/youtube/v3/${path}?${qs}`, { cache: "no-store" });
  const data = (await res.json()) as YtJson;
  if (!res.ok || data.error) {
    throw new Error(data.error?.message || `YouTube API error ${res.status}`);
  }
  return data;
}

export async function getYouTube(): Promise<{ status: CheckStatus; text: string }> {
  const key = process.env.YOUTUBE_API_KEY;
  const handle = process.env.YOUTUBE_HANDLE;
  if (!key || !handle) return { status: "off", text: NOT_CONNECTED };

  const hit = cache.get();
  if (hit) return { status: "ok", text: hit };

  try {
    const ch = await yt(
      "channels",
      { part: "snippet,statistics,contentDetails", forHandle: handle },
      key,
    );
    const c = ch.items?.[0];
    if (!c) {
      return { status: "error", text: `ERROR: YouTube channel "${handle}" nahi mila. YOUTUBE_HANDLE check karo.` };
    }
    const uploads: string | undefined = c.contentDetails?.relatedPlaylists?.uploads;
    let videosText = "koi video nahi mila";
    if (uploads) {
      const pl = await yt("playlistItems", { part: "contentDetails", playlistId: uploads, maxResults: "5" }, key);
      const ids = (pl.items ?? [])
        .map((i) => i.contentDetails?.videoId as string | undefined)
        .filter((x): x is string => !!x);
      if (ids.length) {
        const vs = await yt("videos", { part: "snippet,statistics", id: ids.join(",") }, key);
        videosText = (vs.items ?? [])
          .map((v, i) => `${i + 1}. "${v.snippet?.title}" - ${v.statistics?.viewCount ?? "?"} views`)
          .join("; ");
      }
    }
    const s = c.statistics ?? {};
    const text =
      `Channel: ${c.snippet?.title}. Subscribers: ${s.hiddenSubscriberCount ? "hidden" : s.subscriberCount}. ` +
      `Total views: ${s.viewCount}. Videos: ${s.videoCount}. Latest videos: ${videosText}.`;
    cache.set(text);
    return { status: "ok", text };
  } catch (e) {
    return { status: "error", text: `ERROR: YouTube se data nahi aaya (${errText(e)}). YOUTUBE_API_KEY check karo.` };
  }
}
