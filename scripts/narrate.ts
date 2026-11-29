/**
 * Bakes the narrator sound into each raw take with ffmpeg, so phones only
 * ever play a plain AAC file (no live audio processing).
 *
 *   raw takes  →  audio-src/<id>.<ext>
 *   narrated   →  public/audio/<id>.m4a
 *
 * Run `npm run narrate` after tweaking the filters to re-render every take.
 */
import { spawn } from "node:child_process";
import { mkdir, readdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const RAW_DIR = path.join(process.cwd(), "audio-src");
export const OUT_DIR = path.join(process.cwd(), "public", "audio");

/** Below 1 slows the read and lowers the pitch with it. */
const RATE = 0.95;

export const NARRATOR_FILTERS = [
  "aresample=44100",
  "silenceremove=start_periods=1:start_threshold=-45dB:start_silence=0.08",
  "highpass=f=85",
  "bass=g=4.5:f=160:w=0.6",
  "equalizer=f=380:t=q:w=1.1:g=-3",
  "equalizer=f=3200:t=q:w=0.9:g=3",
  "deesser=i=0.4",
  "treble=g=2:f=11000",
  "acompressor=threshold=-26dB:ratio=4:attack=4:release=220:knee=8",
  `asetrate=${Math.round(44100 * RATE)}`,
  "aresample=44100",
  "aecho=1.0:1.0:23|41|67:0.12|0.08|0.05",
  "apad=pad_dur=0.3",
  "loudnorm=I=-16:TP=-1.5:LRA=11",
].join(",");

export function narrate(input: string, output: string) {
  const args = ["-hide_banner", "-loglevel", "error", "-y", "-i", input, "-af", NARRATOR_FILTERS];
  args.push("-ac", "1", "-ar", "44100", "-c:a", "aac", "-b:a", "96k", "-movflags", "+faststart", output);

  return new Promise<void>((resolve, reject) => {
    const ff = spawn("ffmpeg", args);
    let stderr = "";
    ff.stderr.on("data", (d) => (stderr += d));
    ff.on("error", reject);
    ff.on("close", (code) => (code === 0 ? resolve() : reject(new Error(stderr.trim() || `ffmpeg exited with ${code}`))));
  });
}

async function main() {
  await mkdir(OUT_DIR, { recursive: true });
  const files = (await readdir(RAW_DIR)).filter((f) => !f.startsWith("."));
  for (const file of files) {
    const id = path.parse(file).name;
    await narrate(path.join(RAW_DIR, file), path.join(OUT_DIR, `${id}.m4a`));
    console.log(`✓ ${file} → public/audio/${id}.m4a`);
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  });
}
