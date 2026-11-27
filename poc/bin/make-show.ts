/**
 * Builds a duet show (`public/shows/<id>/`) from melody files and their renders:
 * `bun poc/bin/make-show.ts <id> <title> <voice:melody:wav:tele>...`
 *
 * Each voice's melody file keeps its German lyrics, and the syllables the front end read are
 * embedded beside them, so the duet page writes the words at the mouth without reading them as
 * English. The renders must share sample 0 (`t0` is where each voice starts singing).
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const [id, title, ...voiceArgs] = process.argv.slice(2);
if (!id || !title || voiceArgs.length === 0) {
  console.error("usage: bun poc/bin/make-show.ts <id> <title> <voice:melody.json:wav:tele>...");
  process.exit(1);
}

/** The syllables `chimera syllables <lyrics> de` prints. */
function germanSyllables(lyrics: string): unknown[] {
  const out = execFileSync("cmd.exe", ["/c", "poc\\bin\\chimera.bat", "syllables", lyrics, "de"], {
    encoding: "utf8",
    maxBuffer: 1 << 24,
  });
  return JSON.parse(out.slice(out.indexOf("[")));
}

const dir = join("public", "shows", id);
mkdirSync(dir, { recursive: true });
const voices: { name: string; tele: string; melody: string }[] = [];
const wavs: string[] = [];
for (const v of voiceArgs) {
  const [name, melodyPath, wav, tele] = v.split(":");
  const melody = await Bun.file(melodyPath).json();
  const syllables = germanSyllables(melody.lyrics);
  const sounding = (melody.notes as [number, number][]).filter(([midi]) => midi > 0).length;
  if (syllables.length !== sounding) {
    throw new Error(`${melodyPath}: ${syllables.length} syllables for ${sounding} notes`);
  }
  const name2 = `${name.toLowerCase()}.melody.json`;
  writeFileSync(join(dir, name2), JSON.stringify({ ...melody, syllables }, null, 2));
  for (const [file, dest] of [
    [wav, `${name.toLowerCase()}.wav`],
    [tele, `${name.toLowerCase()}.tele`],
  ] as const) {
    if (!existsSync(file)) throw new Error(`${file} missing: render it first`);
    const bytes = await Bun.file(file).arrayBuffer();
    writeFileSync(join(dir, dest), Buffer.from(bytes));
  }
  wavs.push(join(dir, `${name.toLowerCase()}.wav`));
  voices.push({ name, tele: `${name.toLowerCase()}.tele`, melody: name2 });
}

// the mix: the renders summed at sample 0, each a little down so two voices don't clip
const gain = wavs.length > 1 ? 0.55 : 1.0;
const filter = wavs.map((_, i) => `[${i}:a]volume=${gain}[a${i}]`).join(";") + ";" + wavs.map((_, i) => `[a${i}]`).join("") + `amix=inputs=${wavs.length}:normalize=0:duration=longest[out]`;
execFileSync("ffmpeg", ["-y", "-loglevel", "error", ...wavs.flatMap((w) => ["-i", w]), "-filter_complex", filter, "-map", "[out]", "-ar", "48000", "-ac", "1", join(dir, "mix.wav")]);

const bpm = (await Bun.file(voiceArgs[0].split(":")[1]).json()).bpm;
writeFileSync(join(dir, "show.json"), JSON.stringify({ title, audio: "mix.wav", bpm, downbeat: 0, voices }, null, 2));
console.log(`public/shows/${id}/show.json  (${voices.length} voices, ${bpm} bpm)`);
