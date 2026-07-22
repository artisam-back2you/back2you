import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { loadEnv } from "./lib/http";

loadEnv();

const API_KEY = process.env.ELEVENLABS_API_KEY ?? "";
// "Jessica" — a premade casual/conversational female voice available to
// free-tier API keys (library voices like Rachel 402 without a paid plan).
const VOICE_ID = process.env.ELEVENLABS_VOICE_ID ?? "cgSgspJ2msm6clMCkdW9";
const OUT = path.resolve(import.meta.dirname, "..", "public", "audio");
mkdirSync(OUT, { recursive: true });

/** One line per scene; file names match the <Audio> sources in SearchDemo.tsx. */
const LINES: Array<{ id: string; text: string }> = [
  { id: "vo-intro", text: "Meet Back2You — lost and found, minus the lost." },
  {
    id: "vo-user-text",
    text: "Visitors describe what they lost in their own words. Matches stay masked, so their privacy is protected until they claim in person.",
  },
  { id: "vo-user-photo", text: "Can't describe it? Drop a photo and search visually." },
  {
    id: "vo-admin",
    text: "Behind the desk, staff sign in to one searchable inventory — filter by name, export, and process claims, all in one place.",
  },
  { id: "vo-outro", text: "Back2You. Log it. Search it. Return it." },
];

async function generate(line: { id: string; text: string }): Promise<void> {
  const res = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${VOICE_ID}`, {
    method: "POST",
    headers: {
      "xi-api-key": API_KEY,
      "Content-Type": "application/json",
      Accept: "audio/mpeg",
    },
    body: JSON.stringify({
      text: line.text,
      model_id: "eleven_multilingual_v2",
      voice_settings: { stability: 0.5, similarity_boost: 0.75, style: 0.3 },
    }),
  });
  if (!res.ok) {
    throw new Error(`TTS "${line.id}" failed: HTTP ${res.status} — ${await res.text()}`);
  }
  const buf = Buffer.from(await res.arrayBuffer());
  writeFileSync(path.join(OUT, `${line.id}.mp3`), buf);
  console.info(`[voiceover] wrote ${line.id}.mp3 (${(buf.length / 1024).toFixed(0)} KB)`);
}

async function main(): Promise<void> {
  if (!API_KEY) {
    throw new Error("ELEVENLABS_API_KEY must be set in the repo-root .env");
  }
  for (const line of LINES) {
    await generate(line);
  }
  console.info(`[voiceover] done; wrote ${LINES.length} files to ${OUT}`);
}

main().catch((err) => {
  console.error("[voiceover] failed:", err);
  process.exitCode = 1;
});
