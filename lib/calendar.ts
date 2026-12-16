import ical from "node-ical";
import { cfg, makeCache, errText, type CheckStatus } from "./config";

const cache = makeCache<string>(5 * 60 * 1000);

const NOT_CONNECTED = "NOT CONNECTED: GOOGLE_CALENDAR_ICS_URL set nahi hai.";

interface RawEvent {
  type?: string;
  summary?: string | { val?: string };
  start?: Date & { dateOnly?: boolean };
  end?: Date & { dateOnly?: boolean };
  datetype?: string;
  rrule?: { between: (a: Date, b: Date, inc?: boolean) => Date[] };
  exdate?: Record<string, unknown>;
  recurrences?: Record<string, RawEvent>;
}

interface Item {
  title: string;
  start: Date;
  end: Date;
  allDay: boolean;
}

function titleOf(e: RawEvent): string {
  const s = e.summary;
  if (!s) return "(no title)";
  return typeof s === "string" ? s : s.val || "(no title)";
}

function localDateStr(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

function tzDateStr(d: Date, tz: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
}

function fmt(d: Date, tz: string, allDay: boolean): string {
  if (allDay) {
    return new Intl.DateTimeFormat("en-IN", { weekday: "short", day: "numeric", month: "short" }).format(d);
  }
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: tz,
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  }).format(d);
}

export async function getCalendar(): Promise<{ status: CheckStatus; text: string }> {
  const url = process.env.GOOGLE_CALENDAR_ICS_URL;
  if (!url) return { status: "off", text: NOT_CONNECTED };

  const hit = cache.get();
  if (hit) return { status: "ok", text: hit };

  try {
    const { tz } = cfg();
    const data = (await ical.async.fromURL(url)) as unknown as Record<string, RawEvent>;
    const now = new Date();
    const from = new Date(now.getTime() - 2 * 3600 * 1000);
    const to = new Date(now.getTime() + 3 * 24 * 3600 * 1000);
    const todayStr = tzDateStr(now, tz);
    const lastStr = tzDateStr(to, tz);
    const items: Item[] = [];

    const push = (title: string, start: Date, end: Date, allDay: boolean) => {
      if (allDay) {
        // all-day: sirf date ka matlab hota hai. Aaj se agle 3 din tak ke dikhao.
        const sd = localDateStr(start);
        const ed = localDateStr(end); // end exclusive
        if (ed > todayStr && sd <= lastStr) items.push({ title, start, end, allDay });
      } else if (end > from && start < to) {
        items.push({ title, start, end, allDay });
      }
    };

    for (const key of Object.keys(data)) {
      const ev = data[key];
      if (!ev || ev.type !== "VEVENT" || !ev.start) continue;
      const allDay = ev.datetype === "date" || ev.start.dateOnly === true;
      const start = new Date(ev.start);
      const end = ev.end ? new Date(ev.end) : new Date(start.getTime() + (allDay ? 86400000 : 3600000));
      const dur = end.getTime() - start.getTime();

      if (ev.rrule) {
        let dates: Date[] = [];
        try {
          dates = ev.rrule.between(new Date(from.getTime() - dur), to, true);
        } catch {
          dates = [];
        }
        for (const d of dates) {
          const k1 = d.toISOString();
          const k2 = k1.slice(0, 10);
          if (ev.exdate && (ev.exdate[k1] || ev.exdate[k2])) continue;
          const over = ev.recurrences && (ev.recurrences[k1] || ev.recurrences[k2]);
          if (over && over.start) {
            const os = new Date(over.start);
            const oe = over.end ? new Date(over.end) : new Date(os.getTime() + dur);
            push(titleOf(over), os, oe, allDay);
          } else {
            push(titleOf(ev), d, new Date(d.getTime() + dur), allDay);
          }
        }
      } else {
        push(titleOf(ev), start, end, allDay);
      }
    }

    items.sort((a, b) => a.start.getTime() - b.start.getTime());
    const top = items.slice(0, 15);
    const text = top.length
      ? top
          .map((i) =>
            i.allDay
              ? `- ${fmt(i.start, tz, true)} (all day): ${i.title}`
              : `- ${fmt(i.start, tz, false)} to ${new Intl.DateTimeFormat("en-IN", { timeZone: tz, hour: "numeric", minute: "2-digit", hour12: true }).format(i.end)}: ${i.title}`,
          )
          .join("\n")
      : "Agle 3 din mein koi event nahi hai.";
    cache.set(text);
    return { status: "ok", text };
  } catch (e) {
    return {
      status: "error",
      text: `ERROR: Calendar nahi padh paaya (${errText(e)}). GOOGLE_CALENDAR_ICS_URL (secret iCal address) check karo.`,
    };
  }
}
