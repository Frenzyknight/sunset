import { listClips } from "./clips";

export async function GET() {
  return Response.json({ clips: listClips() });
}
