/**
 * A listening test for the German front end: one note per syllable, a gentle arch, so every sound
 * the rules choose can be heard on its own.
 *
 *   bun poc/bin/hoerprobe.ts ["Ich möchte schöne Bücher ..."] [male|female|both]
 *
 * Writes `poc/songs/hoerprobe.json` and renders it through the CLI.
 */
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";

const text = process.argv[2] ?? "Ich möchte schöne Bücher, Köpfchen, Wasser, zwölf Pflichten, Nachtlicht, Grüße, träumen, Feuer, Quelle.";
const voices = process.argv[3] ?? "both";

const out = execFileSync("cmd.exe", ["/c", "poc\\bin\\chimera.bat", "syllables", text, "de"], { encoding: "utf8", maxBuffer: 1 << 24 });
const syls = JSON.parse(out.slice(out.indexOf("["))) as { text: string }[];
if (!syls.length) throw new Error("no syllables");

// an arch from D4 up and back, one beat each, a beat of air every four syllables
const notes: [number, number][] = [];
syls.forEach((_, i) => {
  const step = i % 8;
  const midi = [62, 64, 65, 67, 69, 67, 65, 64][step];
  notes.push([midi, 1]);
  if (step === 7 && i + 1 < syls.length) notes.push([0, 1]);
});

writeFileSync("poc/songs/hoerprobe.json", JSON.stringify({ bpm: 96, lang: "de", lyrics: text, notes }, null, 2));
console.log(`${syls.length} syllables: ${syls.map((s) => s.text).join(" · ")}`);
for (const body of voices === "both" ? ["male", "female"] : [voices]) {
  const r = execFileSync("cmd.exe", ["/c", "poc\\bin\\chimera.bat", "render", "notes", "poc/songs/hoerprobe.json", `poc/out/hoerprobe-${body}`, body], { encoding: "utf8" });
  console.log(r.trim());
}
