import { copyFile, mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { VOICE_IDS } from "@/app/content";
import { narrate, OUT_DIR, RAW_DIR } from "@/scripts/narrate";
import { AUDIO_EXTS, extForMime, listClips } from "../clips";

const MAX_BYTES = 10 * 1024 * 1024;

function guard(id: string) {
  if (process.env.NODE_ENV !== "development") {
    return Response.json(
      { error: "Recordings can only be saved while running `npm run dev`." },
      { status: 403 },
    );
  }
  if (!VOICE_IDS.includes(id)) {
    return Response.json({ error: `Unknown line "${id}".` }, { status: 404 });
  }
  return null;
}

async function removeExisting(dir: string, id: string) {
  await Promise.all(
    AUDIO_EXTS.map((ext) => rm(path.join(/*turbopackIgnore: true*/ dir, `${id}.${ext}`), { force: true })),
  );
}

export async function POST(request: Request, ctx: RouteContext<"/api/voice/[id]">) {
  const { id } = await ctx.params;
  const denied = guard(id);
  if (denied) return denied;

  const ext = extForMime(request.headers.get("content-type") ?? "");
  if (!ext) {
    return Response.json({ error: "Unsupported audio format." }, { status: 415 });
  }

  const data = Buffer.from(await request.arrayBuffer());
  if (data.byteLength === 0 || data.byteLength > MAX_BYTES) {
    return Response.json({ error: "Recording is empty or too large." }, { status: 413 });
  }

  await Promise.all([mkdir(RAW_DIR, { recursive: true }), mkdir(OUT_DIR, { recursive: true })]);
  await Promise.all([removeExisting(RAW_DIR, id), removeExisting(OUT_DIR, id)]);
  const raw = path.join(/*turbopackIgnore: true*/ RAW_DIR, `${id}.${ext}`);
  await writeFile(raw, data);

  let warning: string | undefined;
  try {
    await narrate(raw, path.join(/*turbopackIgnore: true*/ OUT_DIR, `${id}.m4a`));
  } catch (e) {
    await copyFile(raw, path.join(/*turbopackIgnore: true*/ OUT_DIR, `${id}.${ext}`));
    warning =
      (e as NodeJS.ErrnoException).code === "ENOENT"
        ? "Saved without narrator processing: ffmpeg isn't installed (brew install ffmpeg)."
        : `Saved without narrator processing: ${(e as Error).message}`;
  }

  return Response.json({ clips: listClips(), warning });
}

export async function DELETE(_request: Request, ctx: RouteContext<"/api/voice/[id]">) {
  const { id } = await ctx.params;
  const denied = guard(id);
  if (denied) return denied;

  await Promise.all([removeExisting(RAW_DIR, id), removeExisting(OUT_DIR, id)]);
  return Response.json({ clips: listClips() });
}
