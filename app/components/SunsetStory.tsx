"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import { CHAPTERS, NARRATOR, type Chapter, type Sky } from "../content";
import { SoundEngine } from "../lib/sound";

type Clips = Record<string, string>;
type Vars = CSSProperties & Record<`--${string}`, string | number>;

const COLOR_KEYS = ["top", "mid", "horizon", "sun", "cloud", "ink"] as const satisfies readonly (keyof Sky)[];
const COUNTER = CHAPTERS.map((c) => (c.kind === "intro" ? "Intro" : c.kind === "outro" ? "Fin" : c.index!));
const COLORS = CHAPTERS.filter((c) => c.kind === "color");
const OUTRO = CHAPTERS[CHAPTERS.length - 1];
/** Fallback timing for clips whose duration the browser can't read (e.g. MediaRecorder webm). */
const SECONDS_PER_WORD = 0.4;

const toRgb = (hex: string) => {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};
const mix = (a: string, b: string, t: number) => {
  const A = toRgb(a);
  const B = toRgb(b);
  return `rgb(${A.map((v, i) => Math.round(v + (B[i] - v) * t)).join(" ")})`;
};
const smooth = (t: number) => t * t * (3 - 2 * t);
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const toMinutes = (hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
};
const getSections = () => Array.from(document.querySelectorAll<HTMLElement>("[data-chapter]"));
const getSection = (i: number) => document.querySelector<HTMLElement>(`[data-chapter="${i}"]`);
const fmtMinutes = (mins: number) =>
  `${String(Math.floor(mins / 60)).padStart(2, "0")}:${String(Math.floor(mins % 60)).padStart(2, "0")}`;

/** A tiny silent WAV, played inside the first tap so iOS lets the narration start later on scroll. */
function silentWav() {
  const samples = 800;
  const view = new DataView(new ArrayBuffer(44 + samples));
  const tag = (at: number, s: string) => [...s].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)));
  tag(0, "RIFF");
  view.setUint32(4, 36 + samples, true);
  tag(8, "WAVEfmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, 8000, true);
  view.setUint32(28, 8000, true);
  view.setUint16(32, 1, true);
  view.setUint16(34, 8, true);
  tag(36, "data");
  view.setUint32(40, samples, true);
  new Uint8Array(view.buffer, 44).fill(128);
  return URL.createObjectURL(new Blob([view.buffer], { type: "audio/wav" }));
}

function Words({ text }: { text: string }) {
  const words = text.split(" ");
  return words.map((w, i) => (
    <span key={i} className="w" style={{ "--i": i } as Vars}>
      {w}
      {i < words.length - 1 ? " " : ""}
    </span>
  ));
}

function Line({ children, d = 0, className }: { children: React.ReactNode; d?: number; className?: string }) {
  return (
    <span className={`line ${className ?? ""}`} style={{ "--d": d } as Vars}>
      <span>{children}</span>
    </span>
  );
}

export default function SunsetStory() {
  const [loaded, setLoaded] = useState(0);
  const [entered, setEntered] = useState(false);
  const [voice, setVoice] = useState(false);
  const [music, setMusic] = useState(false);
  const [active, setActive] = useState(0);
  const [playing, setPlaying] = useState<number | null>(null);
  const [clips, setClips] = useState<Clips>({});
  const [copied, setCopied] = useState<string | null>(null);

  const clockRef = useRef<HTMLSpanElement>(null);
  const audioRef = useRef<HTMLAudioElement>(null);
  const engineRef = useRef<SoundEngine | null>(null);
  const requested = useRef(-1);
  const playToken = useRef(0);
  const primed = useRef(false);

  const ready = loaded >= 100;
  const hasVoice = Object.keys(clips).length > 0;

  useEffect(() => {
    history.scrollRestoration = "manual";
    window.scrollTo(0, 0);

    const start = performance.now();
    let id = 0;
    const tick = (now: number) => {
      const v = Math.round(smooth(clamp01((now - start) / 1700)) * 100);
      setLoaded(v);
      if (v < 100) id = requestAnimationFrame(tick);
    };
    id = requestAnimationFrame(tick);

    fetch("/api/voice")
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { clips?: Clips } | null) => d?.clips && setClips(d.clips))
      .catch(() => {});

    return () => cancelAnimationFrame(id);
  }, []);

  useEffect(() => {
    document.documentElement.classList.toggle("is-locked", !entered);
  }, [entered]);

  // Scroll → sky. Everything visual is driven by CSS variables written here.
  useEffect(() => {
    const root = document.documentElement;
    const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
    const times = CHAPTERS.map((c) => toMinutes(c.time));
    const last = CHAPTERS.length - 1;
    let raf = 0;
    let current = -1;

    const update = () => {
      raf = 0;
      const vh = window.innerHeight;
      const mid = vh / 2;
      const centers: number[] = [];

      getSections().forEach((el) => {
        const r = el.getBoundingClientRect();
        centers.push(r.top + r.height / 2);
        el.style.setProperty("--sp", clamp01((vh - r.top) / (vh + r.height)).toFixed(4));
      });
      if (centers.length !== CHAPTERS.length) return;

      let f = 0;
      if (mid >= centers[last]) f = last;
      else if (mid > centers[0]) {
        for (let i = 0; i < last; i++) {
          if (mid < centers[i + 1]) {
            f = i + (mid - centers[i]) / (centers[i + 1] - centers[i]);
            break;
          }
        }
      }

      const i = Math.min(Math.floor(f), last - 1);
      const raw = f - i;
      const t = smooth(raw);
      const a = CHAPTERS[i].sky;
      const b = CHAPTERS[i + 1].sky;

      for (const key of COLOR_KEYS) root.style.setProperty(`--${key}`, mix(a[key], b[key], t));
      root.style.setProperty("--sun-y", (a.sunY + (b.sunY - a.sunY) * raw).toFixed(4));
      root.style.setProperty("--stars", (a.stars + (b.stars - a.stars) * t).toFixed(3));
      const max = root.scrollHeight - vh;
      root.style.setProperty("--p", (max > 0 ? clamp01(window.scrollY / max) : 0).toFixed(4));

      if (clockRef.current) clockRef.current.textContent = fmtMinutes(times[i] + (times[i + 1] - times[i]) * raw);
      if (meta) meta.content = mix(a.top, b.top, t);

      const next = Math.round(f);
      if (next !== current) {
        current = next;
        setActive(next);
      }
    };

    const schedule = () => {
      if (!raf) raf = requestAnimationFrame(update);
    };
    update();
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
    };
  }, []);

  // Masked text reveals, replayed each time a chapter scrolls back in from below.
  useEffect(() => {
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (e.isIntersecting) e.target.classList.add("is-in");
          else if (e.boundingClientRect.top > 0) e.target.classList.remove("is-in");
        }
      },
      { threshold: 0.2 },
    );
    getSections().forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, []);

  const play = useCallback(
    (idx: number) => {
      const audio = audioRef.current;
      if (!audio) return;
      requested.current = idx;
      const url = clips[CHAPTERS[idx].id];
      if (!url) {
        audio.pause();
        return;
      }
      if (audio.getAttribute("src") !== url) audio.src = url;
      audio.currentTime = 0;
      const token = ++playToken.current;
      audio.play().catch(() => {
        if (token === playToken.current) setPlaying(null);
      });
    },
    [clips],
  );

  // Narrate whichever chapter settles in view.
  useEffect(() => {
    if (!voice || !entered || requested.current === active) return;
    const t = setTimeout(() => play(active), 450);
    return () => clearTimeout(t);
  }, [active, voice, entered, play]);

  // Karaoke: light up words in step with the clip.
  useEffect(() => {
    if (playing === null) return;
    const audio = audioRef.current;
    const el = document.querySelector<HTMLElement>(`[data-line="${playing}"]`);
    if (!audio || !el) return;
    const n = Number(el.dataset.words);
    let id = 0;
    const tick = () => {
      const d = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : n * SECONDS_PER_WORD;
      el.style.setProperty("--k", ((audio.currentTime / d) * (n + 0.6)).toFixed(3));
      id = requestAnimationFrame(tick);
    };
    tick();
    return () => {
      cancelAnimationFrame(id);
      el.style.removeProperty("--k");
    };
  }, [playing]);

  useEffect(() => {
    const engine = engineRef.current;
    if (!engine) return;
    if (music) engine.startMusic();
    else engine.stopMusic();
  }, [music]);

  useEffect(() => {
    engineRef.current?.setMood(active / (CHAPTERS.length - 1));
  }, [active]);

  // Let the audio hardware sleep when nothing is meant to be heard.
  useEffect(() => {
    if (voice || music) return;
    const t = setTimeout(() => engineRef.current?.suspend(), 2000);
    return () => clearTimeout(t);
  }, [voice, music]);

  useEffect(() => {
    const onVisibility = () => {
      const engine = engineRef.current;
      if (!engine) return;
      if (document.hidden) {
        audioRef.current?.pause();
        engine.suspend();
      } else if (voice || music) {
        engine.resume();
      }
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, [voice, music]);

  /** Must run inside a tap/click so the AudioContext may start. */
  const wakeAudio = () => {
    engineRef.current ??= new SoundEngine();
    engineRef.current.resume();
    const audio = audioRef.current;
    if (audio && !primed.current) {
      primed.current = true;
      audio.src = silentWav();
      audio.play().catch(() => {});
    }
  };

  const enter = (withSound: boolean) => {
    setEntered(true);
    setVoice(withSound);
    setMusic(withSound);
    if (withSound) {
      wakeAudio();
      play(active);
    }
  };

  const toggleVoice = () => {
    if (voice) {
      setVoice(false);
      requested.current = -1;
      audioRef.current?.pause();
    } else {
      wakeAudio();
      setVoice(true);
      play(active);
    }
  };

  const toggleMusic = () => {
    if (!music) wakeAudio();
    setMusic(!music);
  };

  const hear = (idx: number) => {
    wakeAudio();
    setVoice(true);
    play(idx);
  };

  const copy = (c: Chapter) => {
    navigator.clipboard?.writeText(c.hex).then(() => {
      setCopied(c.id);
      setTimeout(() => setCopied((v) => (v === c.id ? null : v)), 1400);
    });
  };

  const intro = CHAPTERS[0];

  return (
    <>
      <div className="sky" aria-hidden>
        <div className="sky-grad" />
        <div className="stars" />
        <div className="sun" />
        <div className="clouds">
          <i />
          <i />
          <i />
          <i />
        </div>
        <div className="sea">
          <div className="reflect" />
        </div>
      </div>
      <div className="grain" aria-hidden />

      <header className="hud">
        <span className="brand">
          Sunset<sup>®</sup>
        </span>
        <span className="clock">
          <i className="clock-dot" />
          <span ref={clockRef}>{intro.time}</span>
        </span>
        <span className="counter">
          <span className="counter-window">
            <span className="counter-reel" style={{ "--a": active } as Vars}>
              {COUNTER.map((l) => (
                <span key={l}>{l}</span>
              ))}
            </span>
          </span>
          <span className="counter-total">/{String(COLORS.length).padStart(2, "0")}</span>
        </span>
      </header>

      <nav className="rail" aria-label="Chapters">
        <span className="rail-fill" />
        {CHAPTERS.map((c, i) => (
          <button
            key={c.id}
            type="button"
            className={i === active ? "on" : ""}
            style={{ "--c": c.hex } as Vars}
            aria-label={`Go to ${c.name}`}
            onClick={() => getSection(i)?.scrollIntoView({ behavior: "smooth", block: "center" })}
          />
        ))}
      </nav>

      <main className="story">
        <section data-chapter={0} className="chapter hero">
          <p className="eyebrow reveal-fade">
            <span>(A field guide)</span>
            <span>Vol. 01</span>
          </p>
          <h1 className="display" aria-label="Sunset">
            <Line>Sun</Line>
            <Line d={1} className="italic">
              set
            </Line>
          </h1>
          <p data-line={0} className="lede reveal-fade" style={{ "--d": 3 } as Vars} data-words={intro.line.split(" ").length}>
            <Words text={intro.line} />
          </p>
          <div className="scroll-cue reveal-fade" style={{ "--d": 5 } as Vars}>
            <span>Scroll</span>
            <span className="cue-track">
              <i />
            </span>
          </div>
        </section>

        {COLORS.map((c) => {
          const i = CHAPTERS.indexOf(c);
          return (
            <section key={c.id} data-chapter={i} className="chapter color" style={{ "--accent": c.hex } as Vars}>
              <div className="meta-row reveal-fade">
                <span>({c.index})</span>
                <span>{c.alias}</span>
                <span>{c.time}</span>
              </div>

              <h2 className="name">
                <Line d={1}>{c.name}</Line>
              </h2>

              <p data-line={i} className="line-text reveal-fade" style={{ "--d": 3 } as Vars} data-words={c.line.split(" ").length}>
                <Words text={c.line} />
              </p>

              <div className="swatch-row reveal-fade" style={{ "--d": 5 } as Vars}>
                <button type="button" className="swatch" onClick={() => copy(c)} aria-label={`Copy ${c.hex}`}>
                  <svg className="orbit" viewBox="0 0 120 120" aria-hidden>
                    <defs>
                      <path id={`ring-${c.id}`} d="M60,60 m-50,0 a50,50 0 1,1 100,0 a50,50 0 1,1 -100,0" />
                    </defs>
                    <text>
                      <textPath href={`#ring-${c.id}`} textLength="312" lengthAdjust="spacing">
                        {`${c.alias} ✺ ${c.hex} ✺ ${c.time} ✺ `}
                      </textPath>
                    </text>
                  </svg>
                  <span className="orb" />
                  <span className={`copied ${copied === c.id ? "show" : ""}`}>Copied</span>
                </button>

                <dl className="facts">
                  <div>
                    <dt>Hex</dt>
                    <dd>{c.hex}</dd>
                  </div>
                  <div>
                    <dt>Note</dt>
                    <dd>{c.fact}</dd>
                  </div>
                  {clips[c.id] && (
                    <button type="button" className={`chip ${playing === i ? "on" : ""}`} onClick={() => hear(i)}>
                      <span className="chip-icon" aria-hidden />
                      {playing === i ? "Listening" : "Hear it"}
                    </button>
                  )}
                </dl>
              </div>
            </section>
          );
        })}

        <section data-chapter={CHAPTERS.length - 1} className="chapter outro">
          <p className="eyebrow reveal-fade">
            <span>({OUTRO.name})</span>
            <span>{OUTRO.time}</span>
          </p>

          <div>
            <h2 className="display display-sm">
              <Line>Look up</Line>
              <Line d={1} className="italic">
                tonight.
              </Line>
            </h2>
            <p
              data-line={CHAPTERS.length - 1}
              className="lede reveal-fade"
              style={{ "--d": 3 } as Vars}
              data-words={OUTRO.line.split(" ").length}
            >
              <Words text={OUTRO.line} />
            </p>
          </div>

          <div className="marquee" aria-hidden>
            <div className="marquee-track">
              {[0, 1].map((k) => (
                <span key={k} className="marquee-set">
                  {[...COLORS, OUTRO].map((c) => (
                    <span key={c.id} style={{ "--c": c.hex } as Vars}>
                      {c.name}
                      <i>✺</i>
                    </span>
                  ))}
                </span>
              ))}
            </div>
          </div>

          <footer className="outro-foot reveal-fade" style={{ "--d": 4 } as Vars}>
            <span>
              Words &amp; voice
              <br />
              <b>{NARRATOR}</b>
            </span>
            <button type="button" className="again-btn" onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}>
              Again ↑
            </button>
          </footer>
        </section>
      </main>

      {entered && (
        <div className="dock">
          <button
            type="button"
            className={`dock-btn ${voice ? "on" : ""} ${playing !== null ? "talking" : ""}`}
            onClick={toggleVoice}
            aria-pressed={voice}
            aria-label="Narration"
          >
            <span className="bars" aria-hidden>
              {[0, 1, 2, 3, 4].map((i) => (
                <i key={i} style={{ "--i": i } as Vars} />
              ))}
            </span>
            Voice
          </button>
          <span className="dock-divider" aria-hidden />
          <button
            type="button"
            className={`dock-btn ${music ? "on" : ""}`}
            onClick={toggleMusic}
            aria-pressed={music}
            aria-label="Background music"
          >
            <span className="disc" aria-hidden />
            Music
          </button>
        </div>
      )}

      <div className={`splash ${ready ? "is-ready" : ""} ${entered ? "is-gone" : ""}`} style={{ "--load": loaded / 100 } as Vars}>
        <div className="splash-top">
          <span className="brand">
            Sunset<sup>®</sup>
          </span>
          <span>Vol. 01 — Field guide</span>
        </div>

        <div className="splash-orb" aria-hidden />

        <div className="splash-bottom">
          <h2 className="splash-title">
            The colours of evening, <em>in five breaths.</em>
          </h2>
          <div className="splash-swap">
            <div className="splash-count" aria-hidden={ready}>
              <span>{String(loaded).padStart(3, "0")}</span>
              <small>Mixing the sky</small>
            </div>
            <div className="splash-actions" aria-hidden={!ready}>
              <button type="button" className="btn btn-primary" onClick={() => enter(true)} tabIndex={ready ? 0 : -1}>
                <span className="btn-wave" aria-hidden>
                  <i />
                  <i />
                  <i />
                </span>
                Enter with sound
              </button>
              <button type="button" className="btn btn-ghost" onClick={() => enter(false)} tabIndex={ready ? 0 : -1}>
                Enter quietly
              </button>
              <p className="splash-hint">
                {hasVoice ? (
                  "Voice + music · headphones on"
                ) : (
                  <>
                    Music only for now · <Link href="/record">Record the narration →</Link>
                  </>
                )}
              </p>
            </div>
          </div>
        </div>
      </div>

      <audio
        ref={audioRef}
        preload="auto"
        playsInline
        onPlaying={(e) => {
          if (e.currentTarget.src.startsWith("blob:")) return;
          setPlaying(requested.current);
          engineRef.current?.duck(true);
        }}
        onPause={() => {
          setPlaying(null);
          engineRef.current?.duck(false);
        }}
        onEnded={() => {
          setPlaying(null);
          engineRef.current?.duck(false);
        }}
      />
    </>
  );
}
