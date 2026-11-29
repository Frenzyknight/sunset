import { mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { VOICE_IDS } from "@/app/content";
import { AUDIO_DIR, AUDIO_EXTS, extForMime, listClips } from "../clips";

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

async function removeExisting(id: string) {
  await Promise.all(
    AUDIO_EXTS.map((ext) => rm(path.join(/*turbopackIgnore: true*/ AUDIO_DIR, `${id}.${ext}`), { force: true })),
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

  await mkdir(AUDIO_DIR, { recursive: true });
  await removeExisting(id);
  await writeFile(path.join(/*turbopackIgnore: true*/ AUDIO_DIR, `${id}.${ext}`), data);

  return Response.json({ clips: listClips() });
}

export async function DELETE(_request: Request, ctx: RouteContext<"/api/voice/[id]">) {
  const { id } = await ctx.params;
  const denied = guard(id);
  if (denied) return denied;

  await removeExisting(id);
  return Response.json({ clips: listClips() });
}
