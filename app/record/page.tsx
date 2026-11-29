import type { Metadata } from "next";
import Recorder from "./Recorder";

export const metadata: Metadata = {
  title: "Record the narration — Sunset",
};

export default function RecordPage() {
  return <Recorder />;
}
