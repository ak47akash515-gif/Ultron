"use client";

import { useEffect, useRef, useState } from "react";

// ---------- Types ----------
type Status = "idle" | "listening" | "thinking" | "speaking";

interface UEvent {
  title: string;
  start: string;
  end: string;
  link: string;
}

interface Msg {
  role: "user" | "model";
  text: string;
  event?: UEvent | null;
  isError?: boolean;
}

interface Settings {
  voice: boolean;
  lang: string;
}

interface Check {
  name: string;
  status: "ok" | "off" | "error";
  detail: string;
}

interface SRAlt {
  transcript: string;
}
interface SRResult {
  isFinal: boolean;
  0: SRAlt;
}
interface SREvent {
  resultIndex: number;
  results: ArrayLike<SRResult>;
}
interface SR {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((e: SREvent) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}
type SRCtor = new () => SR;

// ---------- localStorage helpers ----------
const K_PASS = "ultron.pass";
const K_CHAT = "ultron.chat";
const K_MEM = "ultron.memory";
const K_SET = "ultron.settings";

function load<T>(key: string, fallback: T): T {
  if (typeof window === "undefined") return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function save(key: string, value: unknown) {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // storage full / blocked - ignore
  }
}

function loadPass(): string {
  if (typeof window === "undefined") return "";
  try {
    return window.localStorage.getItem(K_PASS) ?? "";
  } catch {
    return "";
  }
}

// ---------- Small utils ----------
const EXAMPLES = [
  "Kal ka plan kya hai?",
  "Mere YouTube channel ka update do",
  "Kal 4 baje client meeting add karo",
  "Yaad rakhna ki main roz 7 baje gym jaata hoon",
];

const LANGS: Array<{ code: string; label: string }> = [
  { code: "en-IN", label: "Hinglish (en-IN)" },
  { code: "hi-IN", label: "Hindi (hi-IN)" },
  { code: "en-US", label: "English (en-US)" },
];

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function niceTime(iso: string): string {
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/);
  if (!m) return iso;
  const h = Number(m[4]);
  const ap = h >= 12 ? "PM" : "AM";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${Number(m[3])} ${MONTHS[Number(m[2]) - 1]}, ${h12}:${m[5]} ${ap}`;
}

function silentWavUri(): string {
  const samples = 800;
  const buf = new Uint8Array(44 + samples * 2);
  const dv = new DataView(buf.buffer);
  const w = (o: number, s: string) => {
    for (let i = 0; i < s.length; i++) buf[o + i] = s.charCodeAt(i);
  };
  w(0, "RIFF");
  dv.setUint32(4, 36 + samples * 2, true);
  w(8, "WAVE");
  w(12, "fmt ");
  dv.setUint32(16, 16, true);
  dv.setUint16(20, 1, true);
  dv.setUint16(22, 1, true);
  dv.setUint32(24, 8000, true);
  dv.setUint32(28, 16000, true);
  dv.setUint16(32, 2, true);
  dv.setUint16(34, 16, true);
  w(36, "data");
  dv.setUint32(40, samples * 2, true);
  let bin = "";
  for (let i = 0; i < buf.length; i++) bin += String.fromCharCode(buf[i]);
  return "data:audio/wav;base64," + btoa(bin);
}

function trimForTts(text: string): string {
  if (text.length <= 600) return text;
  const cut = text.slice(0, 600);
  const idx = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("? "), cut.lastIndexOf("! "));
  return idx > 200 ? cut.slice(0, idx + 1) : cut;
}

// ---------- Component ----------
export default function Ultron() {
  const [pass, setPassState] = useState<string>(() => loadPass());
  const [lockInput, setLockInput] = useState("");
  const [lockError, setLockError] = useState("");
  const [lockBusy, setLockBusy] = useState(false);

  const [messages, setMessagesState] = useState<Msg[]>(() => load<Msg[]>(K_CHAT, []));
  const [memory, setMemoryState] = useState<string[]>(() => load<string[]>(K_MEM, []));
  const [settings, setSettingsState] = useState<Settings>(() =>
    load<Settings>(K_SET, { voice: true, lang: "en-IN" }),
  );

  const [status, setStatusState] = useState<Status>("idle");
  const [interim, setInterim] = useState("");
  const [typed, setTyped] = useState("");
  const [showSettings, setShowSettings] = useState(false);
  const [checks, setChecks] = useState<Check[] | null>(null);
  const [checking, setChecking] = useState(false);
  const [notice, setNotice] = useState("");

  // refs mirror state so that callbacks (mic, audio) never see stale values
  const passRef = useRef(pass);
  const messagesRef = useRef(messages);
  const memoryRef = useRef(memory);
  const settingsRef = useRef(settings);
  const statusRef = useRef<Status>("idle");
  const recRef = useRef<SR | null>(null);
  const finalRef = useRef("");
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const cancelSpeakRef = useRef<(() => void) | null>(null);
  const speakTokenRef = useRef(0);
  const endRef = useRef<HTMLDivElement | null>(null);

  const setStatus = (s: Status) => {
    statusRef.current = s;
    setStatusState(s);
  };
  const setPass = (p: string) => {
    passRef.current = p;
    setPassState(p);
    try {
      if (p) window.localStorage.setItem(K_PASS, p);
      else window.localStorage.removeItem(K_PASS);
    } catch {
      // ignore
    }
  };
  const setMessages = (next: Msg[]) => {
    messagesRef.current = next;
    setMessagesState(next);
    save(K_CHAT, next.slice(-30));
  };
  const setMemory = (next: string[]) => {
    memoryRef.current = next;
    setMemoryState(next);
    save(K_MEM, next);
  };
  const setSettings = (next: Settings) => {
    settingsRef.current = next;
    setSettingsState(next);
    save(K_SET, next);
  };
  const addMessage = (m: Msg) => setMessages([...messagesRef.current, m].slice(-30));

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages, interim, status]);

  // ---------- API ----------
  async function api(path: string, body?: unknown): Promise<Response> {
    return fetch(path, {
      method: "POST",
      headers: { "content-type": "application/json", "x-ultron-passcode": passRef.current },
      body: JSON.stringify(body ?? {}),
    });
  }

  function lockNow(msg = "") {
    setPass("");
    setLockError(msg);
    setShowSettings(false);
    stopEverything();
  }

  async function unlock(e: React.FormEvent) {
    e.preventDefault();
    if (!lockInput.trim() || lockBusy) return;
    setLockBusy(true);
    setLockError("");
    try {
      const res = await fetch("/api/unlock", {
        method: "POST",
        headers: { "content-type": "application/json", "x-ultron-passcode": lockInput },
        body: "{}",
      });
      if (res.ok) {
        setPass(lockInput);
        setLockInput("");
      } else {
        const j = (await res.json().catch(() => ({}))) as { error?: string };
        setLockError(j.error || "Kuch gadbad ho gayi.");
      }
    } catch {
      setLockError("Internet ya server ki dikkat hai. Thodi der baad try karo.");
    }
    setLockBusy(false);
  }

  // ---------- Voice out ----------
  function unlockAudio() {
    const a = audioRef.current;
    if (a) {
      try {
        a.src = silentWavUri();
        a.play().catch(() => {});
      } catch {
        // ignore
      }
    }
    try {
      if ("speechSynthesis" in window) {
        const u = new SpeechSynthesisUtterance(" ");
        u.volume = 0;
        window.speechSynthesis.speak(u);
      }
    } catch {
      // ignore
    }
  }

  function stopSpeaking() {
    speakTokenRef.current += 1;
    cancelSpeakRef.current?.();
    cancelSpeakRef.current = null;
    const a = audioRef.current;
    if (a) {
      try {
        a.pause();
      } catch {
        // ignore
      }
    }
    try {
      window.speechSynthesis?.cancel();
    } catch {
      // ignore
    }
  }

  function browserSpeak(text: string): Promise<void> {
    return new Promise((resolve) => {
      try {
        if (!("speechSynthesis" in window)) return resolve();
        const synth = window.speechSynthesis;
        const u = new SpeechSynthesisUtterance(text);
        const voices = synth.getVoices();
        const v =
          voices.find((x) => x.lang === "hi-IN") ||
          voices.find((x) => x.lang === "en-IN") ||
          voices.find((x) => x.lang.startsWith("en"));
        if (v) {
          u.voice = v;
          u.lang = v.lang;
        } else {
          u.lang = "hi-IN";
        }
        let finished = false;
        const done = () => {
          if (finished) return;
          finished = true;
          clearTimeout(timer);
          cancelSpeakRef.current = null;
          resolve();
        };
        const timer = setTimeout(done, Math.max(4000, text.length * 110) + 3000);
        cancelSpeakRef.current = done;
        u.onend = done;
        u.onerror = done;
        synth.cancel();
        synth.speak(u);
      } catch {
        resolve();
      }
    });
  }

  async function speak(text: string) {
    if (!settingsRef.current.voice || !text) {
      setStatus("idle");
      return;
    }
    stopSpeaking();
    const token = speakTokenRef.current;
    setStatus("speaking");
    const clean = trimForTts(text);
    let played = false;
    try {
      const res = await api("/api/tts", { text: clean });
      if (res.ok && token === speakTokenRef.current) {
        const blob = await res.blob();
        const url = URL.createObjectURL(blob);
        const a = audioRef.current;
        if (a && token === speakTokenRef.current) {
          await new Promise<void>((resolve, reject) => {
            let ended = false;
            const finish = (ok: boolean) => {
              if (ended) return;
              ended = true;
              clearTimeout(timer);
              cancelSpeakRef.current = null;
              if (ok) resolve();
              else reject(new Error("audio"));
            };
            const timer = setTimeout(() => finish(true), 90000);
            cancelSpeakRef.current = () => finish(true);
            a.onended = () => finish(true);
            a.onerror = () => finish(false);
            a.src = url;
            a.play().then(() => {
              played = true;
            }, () => finish(false));
          });
          URL.revokeObjectURL(url);
        }
      } else if (res.status === 401) {
        lockNow("Passcode dobara daalo.");
        return;
      }
    } catch {
      // fall back to browser voice below
    }
    if (!played && token === speakTokenRef.current) {
      await browserSpeak(clean);
    }
    if (token === speakTokenRef.current) setStatus("idle");
  }

  // ---------- Chat ----------
  async function send(text: string, kind: "chat" | "briefing" = "chat") {
    const message = text.trim();
    if (!message && kind === "chat") return;
    if (statusRef.current === "thinking") return;

    stopSpeaking();
    setNotice("");
    const history = messagesRef.current
      .filter((m) => !m.isError)
      .slice(-10)
      .map((m) => ({ role: m.role, text: m.text }));

    addMessage({ role: "user", text: kind === "briefing" ? "☀️ Morning briefing" : message });
    setStatus("thinking");

    try {
      const res =
        kind === "briefing"
          ? await api("/api/briefing", { memory: memoryRef.current })
          : await api("/api/chat", { message, history, memory: memoryRef.current });

      if (res.status === 401) {
        lockNow("Passcode dobara daalo.");
        return;
      }
      const j = (await res.json().catch(() => ({}))) as {
        reply?: string;
        event?: UEvent | null;
        remember?: string;
        error?: string;
      };
      if (!res.ok || !j.reply) {
        addMessage({ role: "model", text: j.error || "Server se jawab nahi aaya.", isError: true });
        setStatus("idle");
        return;
      }
      addMessage({ role: "model", text: j.reply, event: j.event ?? null });
      if (j.remember) {
        const r = j.remember.trim();
        if (r && !memoryRef.current.includes(r)) {
          setMemory([...memoryRef.current, r].slice(-50));
        }
      }
      await speak(j.reply);
    } catch {
      addMessage({ role: "model", text: "Internet ya server ki dikkat hai. Dobara try karo.", isError: true });
      setStatus("idle");
    }
  }

  // ---------- Mic ----------
  function stopEverything() {
    try {
      recRef.current?.abort();
    } catch {
      // ignore
    }
    recRef.current = null;
    stopSpeaking();
    setInterim("");
    setStatus("idle");
  }

  function startListening() {
    const w = window as unknown as { SpeechRecognition?: SRCtor; webkitSpeechRecognition?: SRCtor };
    const Ctor = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!Ctor) {
      setNotice("Is browser mein mic support nahi hai (Chrome ya Safari try karo). Neeche type karke bhi bol sakte ho.");
      return;
    }
    setNotice("");
    const rec = new Ctor();
    rec.lang = settingsRef.current.lang;
    rec.interimResults = true;
    rec.continuous = false;
    finalRef.current = "";
    rec.onresult = (e) => {
      let interimText = "";
      let finalText = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        if (r.isFinal) finalText += r[0].transcript;
        else interimText += r[0].transcript;
      }
      if (finalText) finalRef.current += finalText;
      setInterim((finalRef.current + " " + interimText).trim());
    };
    rec.onerror = (e) => {
      if (e.error === "not-allowed" || e.error === "service-not-allowed") {
        setNotice("Mic ki permission do (browser settings mein microphone allow karo).");
      } else if (e.error === "network") {
        setNotice("Mic ke liye internet chahiye. Connection check karo.");
      }
    };
    rec.onend = () => {
      recRef.current = null;
      const finalText = finalRef.current.trim();
      finalRef.current = "";
      setInterim("");
      if (statusRef.current !== "listening") return;
      if (finalText) void send(finalText);
      else setStatus("idle");
    };
    recRef.current = rec;
    try {
      rec.start();
      setStatus("listening");
    } catch {
      recRef.current = null;
      setStatus("idle");
    }
  }

  function onOrbTap() {
    unlockAudio();
    const s = statusRef.current;
    if (s === "listening") {
      // stop and send what we have
      try {
        recRef.current?.stop();
      } catch {
        // ignore
      }
      return;
    }
    if (s === "speaking") {
      stopSpeaking();
      setStatus("idle");
      return;
    }
    if (s === "thinking") return;
    startListening();
  }

  function onSendTyped(e: React.FormEvent) {
    e.preventDefault();
    const t = typed.trim();
    if (!t) return;
    unlockAudio();
    setTyped("");
    void send(t);
  }

  function onChip(t: string) {
    unlockAudio();
    void send(t);
  }

  function onBriefing() {
    unlockAudio();
    void send("", "briefing");
  }

  // ---------- Settings ----------
  async function runCheck() {
    setChecking(true);
    setChecks(null);
    try {
      const res = await api("/api/health");
      if (res.status === 401) {
        lockNow("Passcode dobara daalo.");
        return;
      }
      const j = (await res.json()) as { checks?: Check[]; error?: string };
      setChecks(j.checks ?? [{ name: "Setup check", status: "error", detail: j.error || "Jawab nahi aaya." }]);
    } catch {
      setChecks([{ name: "Setup check", status: "error", detail: "Server tak pahunch nahi paya." }]);
    }
    setChecking(false);
  }

  // ---------- Render ----------
  if (!pass) {
    return (
      <main className="app lock">
        <div className="orb big idle" aria-hidden="true" />
        <h1 className="logo">ULTRON</h1>
        <form onSubmit={unlock} className="lockForm">
          <input
            type="password"
            className="field"
            placeholder="Passcode"
            value={lockInput}
            onChange={(e) => setLockInput(e.target.value)}
            autoComplete="current-password"
            autoFocus
          />
          <button type="submit" className="btn primary" disabled={lockBusy}>
            {lockBusy ? "Check ho raha hai..." : "Unlock"}
          </button>
          {lockError && <p className="err">{lockError}</p>}
        </form>
      </main>
    );
  }

  const statusText: Record<Status, string> = {
    idle: "Tap karke bolo",
    listening: "Sun raha hoon... (tap = bhejo)",
    thinking: "Soch raha hoon...",
    speaking: "Bol raha hoon... (tap = roko)",
  };

  return (
    <main className="app">
      <header className="top">
        <span className="brand">
          <span className="dot">●</span> ULTRON
        </span>
        <button className="iconBtn" onClick={() => setShowSettings(true)} aria-label="Settings">
          ⚙︎
        </button>
      </header>

      <section className="chat">
        {messages.length === 0 && !interim && (
          <div className="empty">
            <p>Namaste! Main ULTRON hoon. Kuch poochho ya neeche se chuno:</p>
            <div className="chips">
              {EXAMPLES.map((c) => (
                <button key={c} className="chip" onClick={() => onChip(c)}>
                  {c}
                </button>
              ))}
            </div>
          </div>
        )}
        {messages.map((m, i) => (
          <div key={i} className={`row ${m.role === "user" ? "me" : "bot"}`}>
            <div className={`bubble ${m.role === "user" ? "me" : "bot"} ${m.isError ? "error" : ""}`}>
              {m.text}
              {m.event && (
                <a className="evcard" href={m.event.link} target="_blank" rel="noopener noreferrer">
                  📅 Add to Calendar: {m.event.title} · {niceTime(m.event.start)}
                </a>
              )}
            </div>
          </div>
        ))}
        {interim && (
          <div className="row me">
            <div className="bubble me faded">{interim}</div>
          </div>
        )}
        <div ref={endRef} />
      </section>

      <footer className="dock">
        {notice && <p className="notice">{notice}</p>}
        <button className={`orb ${status}`} onClick={onOrbTap} aria-label="Mic" />
        <p className="status">{statusText[status]}</p>
        <button className="btn ghost" onClick={onBriefing} disabled={status === "thinking"}>
          ☀️ Morning briefing
        </button>
        <form className="typeRow" onSubmit={onSendTyped}>
          <input
            className="field"
            placeholder="Yahan type karo..."
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            maxLength={2000}
          />
          <button type="submit" className="btn primary" disabled={!typed.trim() || status === "thinking"}>
            ➤
          </button>
        </form>
      </footer>

      <audio ref={audioRef} playsInline preload="auto" />

      {showSettings && (
        <div className="overlay" onClick={() => setShowSettings(false)}>
          <div className="sheet" onClick={(e) => e.stopPropagation()}>
            <div className="sheetHead">
              <strong>Settings</strong>
              <button className="iconBtn" onClick={() => setShowSettings(false)} aria-label="Band karo">
                ✕
              </button>
            </div>

            <label className="setRow">
              <span>Voice reply</span>
              <input
                type="checkbox"
                checked={settings.voice}
                onChange={(e) => {
                  setSettings({ ...settings, voice: e.target.checked });
                  if (!e.target.checked) {
                    stopSpeaking();
                    if (statusRef.current === "speaking") setStatus("idle");
                  }
                }}
              />
            </label>

             <label className="setRow">
              <span>Mic language</span>
              <select
                className="field small"
                value={settings.lang}
                onChange={(e) => setSettings({ ...settings, lang: e.target.value })}
              >
                {LANGS.map((l) => (
                  <option key={l.code} value={l.code}>
                    {l.label}
                  </option>
                ))}
              </select>
            </label>

            <button className="btn ghost wide" onClick={runCheck} disabled={checking}>
              {checking ? "Check ho raha hai..." : "🔍 Setup check"}
            </button>
            {checks && (
              <ul className="checks">
                {checks.map((c) => (
                  <li key={c.name}>
                    <span>{c.status === "ok" ? "✅" : c.status === "off" ? "⚪" : "❌"}</span>
                    <div>
                      <b>{c.name}</b>
                      <small>{c.detail}</small>
                    </div>
                  </li>
                ))}
              </ul>
            )}

            <h3 className="h3">Memory ({memory.length}/50)</h3>
            {memory.length === 0 && <p className="muted">Abhi kuch yaad nahi. Bolo: &quot;Yaad rakhna ki...&quot;</p>}
            <ul className="mem">
              {memory.map((m, i) => (
                <li key={i}>
                  <span>{m}</span>
                  <button className="iconBtn" onClick={() => setMemory(memory.filter((_, j) => j !== i))} aria-label="Delete">
                    ✕
                  </button>
                </li>
              ))}
            </ul>

            <div className="setBtns">
              <button
                className="btn ghost"
                onClick={() => {
                  setMessages([]);
                  setShowSettings(false);
                }}
              >
                Chat clear
              </button>
              <button className="btn danger" onClick={() => lockNow()}>
                🔒 Lock
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
