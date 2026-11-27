/**
 * A song from an ABC file to a 9:16 video, in one go.
 *
 *   bun poc/bin/song.ts poc/songs/tune.abc [male|female|both] [--bpm 104]
 *
 * ABC → melody file (`abc-to-notes.ts`, pitches and lengths from the file) → offline render with
 * telemetry → duet show → capture of the show page. The words come from the file's `w:` line and
 * are sung by the German front end.
 */
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";

const args = process.argv.slice(2);
const flag = (name: string) => {
  const i = args.indexOf(`--${name}`);
  if (i < 0) return undefined;
  const v = args[i + 1];
  args.splice(i, 2);
  return v;
};
const bpm = flag("bpm");
const chords = flag("chords", "C F C G");
const drums = flag("drums", "basic");
const strudelPattern = flag("strudel");
const music = args.includes("--music") || args.includes("--music=1") || Boolean(strudelPattern);
if (args.includes("--music")) args.splice(args.indexOf("--music"), 1);
const [abc, voiceArg = "both"] = args;
if (!abc) {
  console.error("usage: bun poc/bin/song.ts <tune.abc> [male|female|both] [--bpm 104]");
  process.exit(1);
}
const slug = basename(abc).replace(/\.abc$/i, "");
const melody = `poc/songs/${slug}.json`;
const voices = voiceArg === "both" ? ["male", "female"] : [voiceArg];
// forward slashes: the CLI runs in a Linux container
const showDir = `public/shows/${slug}`;
mkdirSync(showDir, { recursive: true });

const run = (cmd: string, argv: string[]) => {
  const r = spawnSync(cmd, argv, { encoding: "utf8", shell: true });
  const text = `${r.stdout ?? ""}${r.stderr ?? ""}`.trim();
  if (r.status !== 0) throw new Error(`${cmd} failed:\n${text}`);
  return text;
};
const chimera = (argv: string[]) => run("poc\\bin\\chimera.bat", argv);

console.log(run("bun", ["poc\\bin\\abc-to-notes.ts", abc, melody, "de", ...(bpm ? ["--bpm", bpm] : [])]).split("\n")[0]);

const bpmOf = (JSON.parse(readFileSync(melody, "utf8")) as { bpm: number }).bpm;
const tele: string[] = [];
for (const v of voices) {
  const wav = `poc/out/${slug}-${v}.wav`;
  const t = `${showDir}/${v}.tele`;
  console.log(chimera(["render", "notes", melody, `poc/out/${slug}-${v}`, v, "--tele", t]));
  tele.push(`${v === "male" ? "Maennerstimme" : "Frauenstimme"}:${melody}:${wav}:${t}`);
}
console.log(run("bun", ["poc\\bin\\make-show.ts", slug, slug, ...tele]).trim());

// a backing under the voices: a Strudel pattern, or the built-in chiptune from the melody file
if (music) {
  const t0 = (JSON.parse(readFileSync(melody, "utf8")) as { t0?: number }).t0 ?? 0.3;
  const backing = `poc/out/${slug}-backing.wav`;
  if (strudelPattern) {
    console.log(run("bun", ["poc\\bin\\strudel.ts", strudelPattern, backing, "--bpm", String(bpmOf)]).trim());
  } else {
    console.log(run("bun", ["poc\\bin\\backing.ts", melody, backing, "--chords", chords, "--drums", drums]).trim());
  }
  const mixed = join(showDir, "mix-music.wav");
  // the pattern's cycle 0 is the melody's beat 0, which the voice starts singing at its t0
  run("ffmpeg", ["-y", "-loglevel", "error", "-i", join(showDir, "mix.wav"), "-i", backing, "-filter_complex", `[1:a]adelay=${Math.round(t0 * 1000)}:all=1,volume=0.35[m];[0:a][m]amix=inputs=2:normalize=0:duration=longest[out]`, "-map", "[out]", "-ar", "48000", "-ac", "1", mixed]);
  // the show plays the mix with the music
  cpSync(mixed, join(showDir, "mix.wav"));
  console.log(`backing under the voices: ${strudelPattern ?? chords}`);
}

// the page caches public/ at start: write the show, then the capture reads it from disk
const out = `poc/out/${slug}-9x16.mp4`;
console.log(run("bun", ["poc\\bin\\record-show.ts", slug, out]).split("\n").filter((l) => !l.includes("duration")).join("\n"));
if (!existsSync(out)) throw new Error("no video was written");
console.log(`\n${out}  (${voices.length} voice${voices.length > 1 ? "s" : ""}, ${bpmOf} bpm)`);
if (existsSync(join(showDir, "mix.wav"))) cpSync(join(showDir, "mix.wav"), `poc/out/${slug}.wav`);
