"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { CHAPTERS } from "../content";
import { SoundEngine } from "../lib/sound";

type Clips = Record<string, string>;
type Take = { blob: Blob; url: string; type: string };

/** mp4/AAC first: it plays everywhere, including iOS. */
const MIME_TYPES = ["audio/mp4", "audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus"];
const MAX_SECONDS = 15;

const label = (i: number) =>
  CHAPTERS[i].kind === "intro" ? "Intro" : CHAPTERS[i].kind === "outro" ? "Outro" : `${CHAPTERS[i].index} · ${CHAPTERS[i].name}`;

function micError(e: unknown) {
  if (!window.isSecureContext) return "The microphone only works on localhost or HTTPS.";
  if (e instanceof DOMException && e.name === "NotAllowedError")
    return "Microphone access was blocked. Allow it in your browser's site settings and try again.";
  if (e instanceof DOMException && e.name === "NotFoundError") return "No microphone found.";
  return e instanceof Error ? e.message : "Could not start recording.";
}

export default function Recorder() {
  const [clips, setClips] = useState<Clips>({});
  const [takes, setTakes] = useState<Record<string, Take>>({});
  const [recording, setRecording] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [insecure, setInsecure] = useState(false);
  const [previewing, setPreviewing] = useState<string | null>(null);

  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const meterRef = useRef<HTMLElement | null>(null);
  const timerRef = useRef<HTMLSpanElement | null>(null);
  const loopRef = useRef(0);
  const urlsRef = useRef<string[]>([]);
  const engineRef = useRef<SoundEngine | null>(null);
  const previewRef = useRef<HTMLAudioElement>(null);

  useEffect(() => {
    const urls = urlsRef.current;
    fetch("/api/voice")
      .then((r) => r.json())
      .then((d: { clips: Clips }) => setClips(d.clips))
      .catch(() => {});
    const t = setTimeout(() => setInsecure(!window.isSecureContext), 0);

    return () => {
      clearTimeout(t);
      cancelAnimationFrame(loopRef.current);
      recorderRef.current?.stop();
      streamRef.current?.getTracks().forEach((track) => track.stop());
      audioCtxRef.current?.close();
      engineRef.current?.ctx.close();
      urls.forEach((u) => URL.revokeObjectURL(u));
    };
  }, []);

  const getStream = async () => {
    if (streamRef.current) return streamRef.current;
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    });
    streamRef.current = stream;
    return stream;
  };

  const stop = () => {
    cancelAnimationFrame(loopRef.current);
    recorderRef.current?.stop();
    recorderRef.current = null;
    setRecording(null);
  };

  const start = async (id: string) => {
    setError(null);
    try {
      const stream = await getStream();
      const mimeType = MIME_TYPES.find((m) => MediaRecorder.isTypeSupported(m));
      const rec = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
      const chunks: Blob[] = [];

      rec.ondataavailable = (e) => {
        if (e.data.size) chunks.push(e.data);
      };
      rec.onstop = () => {
        const type = (rec.mimeType || mimeType || "audio/webm").split(";")[0];
        const blob = new Blob(chunks, { type });
        const url = URL.createObjectURL(blob);
        urlsRef.current.push(url);
        setTakes((t) => ({ ...t, [id]: { blob, url, type } }));
      };

      audioCtxRef.current ??= new AudioContext();
      const ctx = audioCtxRef.current;
      await ctx.resume();
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 512;
      ctx.createMediaStreamSource(stream).connect(analyser);
      const samples = new Float32Array(analyser.fftSize);

      rec.start();
      recorderRef.current = rec;
      setRecording(id);

      const began = ctx.currentTime;
      const loop = () => {
        const secs = ctx.currentTime - began;
        analyser.getFloatTimeDomainData(samples);
        const rms = Math.sqrt(samples.reduce((s, v) => s + v * v, 0) / samples.length);
        if (meterRef.current) meterRef.current.style.transform = `scaleX(${Math.min(1, rms * 6)})`;
        if (timerRef.current) timerRef.current.textContent = `${secs.toFixed(1)}s`;
        if (secs >= MAX_SECONDS) return stop();
        loopRef.current = requestAnimationFrame(loop);
      };
      loop();
    } catch (e) {
      setError(micError(e));
    }
  };

  const save = async (id: string) => {
    const take = takes[id];
    if (!take) return;
    setBusy(id);
    setError(null);
    try {
      const res = await fetch(`/api/voice/${id}`, {
        method: "POST",
        headers: { "Content-Type": take.type },
        body: take.blob,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Could not save the recording.");
      setClips(data.clips);
      setTakes((t) => {
        const next = { ...t };
        delete next[id];
        return next;
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save the recording.");
    } finally {
      setBusy(null);
    }
  };

  const preview = (id: string, url: string) => {
    const el = previewRef.current;
    if (!el) return;
    if (previewing === id) {
      el.pause();
      return;
    }
    engineRef.current ??= new SoundEngine();
    engineRef.current.resume();
    engineRef.current.attachVoice(el);
    el.src = url;
    el.play().then(() => setPreviewing(id)).catch(() => setPreviewing(null));
  };

  const discard = (id: string) =>
    setTakes((t) => {
      const next = { ...t };
      delete next[id];
      return next;
    });

  const savedCount = CHAPTERS.filter((c) => clips[c.id]).length;

  return (
    <main className="rec">
      <div className="rec-top">
        <Link href="/">← Back to the story</Link>
        <span>
          {savedCount}/{CHAPTERS.length} saved
        </span>
      </div>

      <h1 className="rec-title">
        Lend it <em>your voice.</em>
      </h1>
      <p className="rec-intro">
        {CHAPTERS.length} short lines, about 30 seconds in total. Tap record, read the line, tap stop, listen back,
        then save. Files are written to <code>public/audio/</code>.
      </p>
      <p className="rec-intro">
        The site plays your takes through a narrator chain: warmth, presence, compression, a little room, and a
        slightly lower, slower read. For the best result, stay a hand&apos;s width from the mic and speak calmly. Use{" "}
        <b>Narrator</b> to hear the processed version.
      </p>

      {insecure && (
        <p className="rec-alert">
          The microphone needs a secure page. Open this on <code>localhost</code>, or to record from your phone run{" "}
          <code>npm run dev -- --experimental-https</code> and open the HTTPS address it prints.
        </p>
      )}
      {error && <p className="rec-alert">{error}</p>}

      <ol className="rec-list">
        {CHAPTERS.map((c, i) => {
          const take = takes[c.id];
          const saved = clips[c.id];
          const isRec = recording === c.id;
          return (
            <li key={c.id} className={`rec-card ${isRec ? "is-recording" : ""}`} style={{ "--c": c.hex } as CSSProperties}>
              <div className="rec-head">
                <span>
                  <i />
                  {label(i)}
                </span>
                <span className={`rec-status ${saved ? "saved" : ""}`}>
                  {take ? "Unsaved take" : saved ? "● Saved" : "○ Not recorded"}
                </span>
              </div>

              <p className="rec-line">{c.line}</p>

              {isRec && (
                <div className="rec-live">
                  <span className="rec-dot" />
                  <span ref={timerRef}>0.0s</span>
                  <span className="rec-meter">
                    <i ref={meterRef} />
                  </span>
                </div>
              )}

              <div className="rec-actions">
                {isRec ? (
                  <button type="button" className="rec-btn danger" onClick={stop}>
                    ■ Stop
                  </button>
                ) : (
                  <button
                    type="button"
                    className={`rec-btn ${!take && !saved ? "primary" : ""}`}
                    onClick={() => start(c.id)}
                    disabled={recording !== null || busy !== null}
                  >
                    ● {take || saved ? "Re-record" : "Record"}
                  </button>
                )}
                {take && !isRec && (
                  <>
                    <button
                      type="button"
                      className="rec-btn primary"
                      onClick={() => save(c.id)}
                      disabled={busy !== null}
                    >
                      {busy === c.id ? "Saving…" : "Save take"}
                    </button>
                    <button type="button" className="rec-btn" onClick={() => discard(c.id)}>
                      Discard
                    </button>
                  </>
                )}
                {!isRec && (take || saved) && (
                  <button type="button" className="rec-btn" onClick={() => preview(c.id, take?.url ?? saved)}>
                    {previewing === c.id ? "■ Stop" : "▶ Narrator"}
                  </button>
                )}
                {!isRec && (take || saved) && <audio controls src={take?.url ?? saved} preload="metadata" />}
              </div>
            </li>
          );
        })}
      </ol>
      <audio ref={previewRef} onPause={() => setPreviewing(null)} onEnded={() => setPreviewing(null)} />
    </main>
  );
}
