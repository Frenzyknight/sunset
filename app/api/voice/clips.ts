import { readdirSync, statSync } from "node:fs";
import path from "node:path";
import { VOICE_IDS } from "@/app/content";

export const AUDIO_DIR = path.join(process.cwd(), "public", "audio");

/** Ordered by preference when more than one file exists for the same line. */
export const AUDIO_EXTS = ["m4a", "mp3", "wav", "webm", "ogg"] as const;

export type Clips = Record<string, string>;

export function listClips(): Clips {
  let files: string[] = [];
  try {
    files = readdirSync(AUDIO_DIR);
  } catch {
    return {};
  }

  const clips: Clips = {};
  for (const id of VOICE_IDS) {
    const ext = AUDIO_EXTS.find((e) => files.includes(`${id}.${e}`));
    if (!ext) continue;
    const file = `${id}.${ext}`;
    const version = Math.round(statSync(path.join(AUDIO_DIR, file)).mtimeMs);
    clips[id] = `/audio/${file}?v=${version}`;
  }
  return clips;
}

export function extForMime(mime: string): (typeof AUDIO_EXTS)[number] | null {
  const type = mime.split(";")[0].trim().toLowerCase();
  if (type === "audio/mp4" || type === "audio/aac" || type === "audio/x-m4a") return "m4a";
  if (type === "audio/mpeg") return "mp3";
  if (type === "audio/wav" || type === "audio/x-wav") return "wav";
  if (type === "audio/webm") return "webm";
  if (type === "audio/ogg") return "ogg";
  return null;
}
