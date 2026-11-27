/**
 * An ABC tune → a CHIMERA melody file (`bpm`, `lang`, `lyrics`, `notes`, `syllables`).
 *
 *   bun poc/bin/abc-to-notes.ts poc/songs/song.abc [out.json] [de|en|tr] [--bpm 104]
 *
 * ABC is the plain-text notation most folk-song archives use (abcnotation.com has tens of
 * thousands of tunes, many German), and a scorebook's melody is a file, not something to retype:
 * pitches and note lengths come from the file, the syllables from its `w:` lyric line.
 *
 * Supported: notes A–G in both octaves with `,` and `'`, accidentals `^ _ =`, key signatures,
 * lengths (`G2`, `G/2`, `G3/2`), ties `-`, rests `z`, barlines and repeats (played once through),
 * `Q:` tempo, and `w:` lyric lines (`-` joins a syllable to its word, `*` skips a note).
 */
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";

const args = process.argv.slice(2);
const flag = (name: string) => {
  const i = args.indexOf(`--${name}`);
  if (i < 0) return undefined;
  const v = args[i + 1];
  args.splice(i, 2);
  return v;
};
const bpmArg = flag("bpm");
const [abcPath, outArg, lang = "de"] = args;
if (!abcPath) {
  console.error("usage: bun poc/bin/abc-to-notes.ts <tune.abc> [out.json] [de|en|tr] [--bpm 104]");
  process.exit(1);
}
const out = outArg ?? abcPath.replace(/\.abc$/i, ".json");
const text = readFileSync(abcPath, "utf8");

// ---------------------------------------------------------------- header
const fields: Record<string, string[]> = {};
const body: string[] = [];
let inBody = false;
for (const raw of text.split(/\r?\n/)) {
  const m = /^([A-Za-z]):\s*(.*)$/.exec(raw);
  if (!inBody && m) {
    (fields[m[1].toUpperCase()] ??= []).push(m[2].trim());
    if (m[1].toUpperCase() === "K") inBody = true;
    continue;
  }
  if (!inBody) continue;
  if (/^[A-Za-z]:/.test(raw)) {
    // an inline field after K: (V:, w:, W: …)
    const k = /^([A-Za-z]):/.exec(raw)![1].toUpperCase();
    (fields[k] ??= []).push(raw.replace(/^[A-Za-z]:\s*/, "").trim());
    continue;
  }
  body.push(raw);
}

/** the default note length, in quarter-note beats (`L:1/8` → 0.5) */
function unit(): number {
  const l = fields.L?.[0] ?? "1/8";
  const [n, d] = l.split("/").map(Number);
  return (n / (d || 1)) * 4;
}

/** the key's sharps and flats: `K:G` → F sharp, `K:F` → B flat */
function keySignature(k: string): Record<string, number> {
  const mode = k.trim().split(/\s/)[0] ?? "";
  const letter = mode[0]?.toUpperCase() ?? "C";
  const sharpKeys: Record<string, string[]> = { G: ["F"], D: ["F", "C"], A: ["F", "C", "G"], E: ["F", "C", "G", "D"], B: ["F", "C", "G", "D", "A"], "F#": ["F", "C", "G", "D", "A", "E"], "C#": ["F", "C", "G", "D", "A", "E", "B"] };
  const flatKeys: Record<string, string[]> = { F: ["B"], Bb: ["B", "E"], Eb: ["B", "E", "A"], Ab: ["B", "E", "A", "D"], Db: ["B", "E", "A", "D", "G"], Gb: ["B", "E", "A", "D", "G", "C"], Cb: ["B", "E", "A", "D", "G", "C", "F"] };
  const accidental = mode.slice(1).startsWith("#") ? "#" : mode.slice(1).startsWith("b") ? "b" : "";
  const name = letter + accidental;
  // a minor key has its relative major's signature
  const minor: Record<string, string> = { A: "C", E: "G", B: "D", "F#": "A", "C#": "E", "G#": "B", "D#": "F#", D: "F", G: "Bb", C: "Eb", F: "Ab", Bb: "Db", Eb: "Gb" };
  const isMinor = /m(in|inor)?\b/.test(mode.slice(1)) || mode.slice(1).startsWith("m");
  const key = isMinor ? (minor[name] ?? "C") : name;
  const sig: Record<string, number> = {};
  for (const l of sharpKeys[key] ?? []) sig[l] = 1;
  for (const l of flatKeys[key] ?? []) sig[l] = -1;
  return sig;
}

const SEMI: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const sig = keySignature(fields.K?.[0] ?? "C");
const lyrics = (fields.W ?? []).join(" ").replace(/\s+/g, " ").trim();
const wLines = fields.W ?? [];

// ---------------------------------------------------------------- body → notes
type Note = { midi: number; beats: number; tie?: boolean };
const notes: Note[] = [];
const music = body.join("\n");

/** how long a token's length suffix says, in quarter beats */
function length(rest: string): number {
  let l = unit();
  let i = 0;
  if (rest[i] === "/") {
    i++;
    let div = 1;
    while (rest[i] === "/") {
      div *= 2;
      i++;
    }
    const num = /^\d+/.exec(rest.slice(i));
    if (num) {
      i += num[0].length;
      l = unit() / (2 ** div * Number(num[0]));
    } else l = unit() / 2 ** div;
  } else {
    const num = /^\d+/.exec(rest.slice(i));
    if (num) {
      i += num[0].length;
      let n = Number(num[0]);
      let d = 1;
      if (rest[i] === "/") {
        i++;
        const dnum = /^\d+/.exec(rest.slice(i));
        if (dnum) {
          d = Number(dnum[0]);
          i += dnum[0].length;
        } else d = 2;
      }
      l = unit() * (n / d);
    }
  }
  return l;
}

for (let i = 0; i < music.length; ) {
  const c = music[i];
  if (/\s/.test(c) || "|:[]{}!".includes(c) || c === "\r") {
    i++;
    continue;
  }
  if (c === "%" ) {
    while (i < music.length && music[i] !== "\n") i++;
    continue;
  }
  if (c === '"') {
    while (i < music.length && music[i] !== '"') i++;
    i++;
    continue;
  }
  // an accidental before the letter, or a rest
  let accidental = 0;
  let j = i;
  while (music[j] === "^" || music[j] === "_" || music[j] === "=") {
    accidental += music[j] === "^" ? 1 : music[j] === "_" ? -1 : 0;
    if (music[j] === "=") accidental = 99; // a natural: cancels the signature
    j++;
  }
  const letter = music[j];
  if (letter === "z" || letter === "x") {
    const rest = /^[zZxX][\d/]*/.exec(music.slice(i))![0];
    notes.push({ midi: 0, beats: length(rest.slice(1)) });
    i += rest.length;
    continue;
  }
  if (!/[A-Ga-g]/.test(letter ?? "")) {
    i++;
    continue;
  }
  let k = j + 1;
  let octave = letter === letter.toUpperCase() ? 4 : 5;
  while (music[k] === "," || music[k] === "'") {
    octave += music[k] === "," ? -1 : 1;
    k++;
  }
  const rest = music.slice(k);
  const lenToken = /^([\d/]+)/.exec(rest)?.[0] ?? "";
  const beats = length(lenToken);
  k += lenToken.length;
  const upper = letter.toUpperCase();
  const base = accidental === 99 ? 0 : accidental !== 0 ? accidental : (sig[upper] ?? 0);
  const midi = (octave + 1) * 12 + SEMI[upper] + base;
  // a tie joins this note to the next
  const tie = music[k] === "-";
  if (tie) k++;
  notes.push({ midi, beats, tie });
  i = k;
}
// ties: one held note
const sung = notes.filter((n) => {
  if (!n.tie) return true;
  const next = notes[notes.indexOf(n) + 1];
  if (next) next.beats += n.beats;
  return false;
});

// ---------------------------------------------------------------- lyrics → one syllable per note
if (!wLines.length) throw new Error(`${abcPath}: no w: lyric line (add one, or write the melody by hand)`);
const raw = wLines
  .join(" ")
  .split(/\s+/)
  .filter((t) => t && t !== "|" && t !== "|]");
// ABC's `w:` puts a word's syllables in one token, split by `-` ("Al-le", or "Al-" "le"), and one
// syllable is one note; `*` skips a note, `_` holds the syllable before
let lyricsText = "";
const perNote: string[] = [];
{
  let word = "";
  const words: string[] = [];
  for (const tok of raw) {
    if (tok === "*" || tok === "_") {
      if (tok === "*") perNote.push("");
      continue;
    }
    const joinNext = tok.endsWith("-");
    const body = tok.replace(/-+$/, "");
    for (const part of body.split("-").filter(Boolean)) {
      perNote.push(part);
      word += part;
    }
    if (!joinNext) {
      words.push(word);
      word = "";
    }
  }
  if (word) words.push(word);
  lyricsText = words.join(" ");
}

const sounding = sung.filter((n) => n.midi > 0).length;
if (perNote.length !== sounding) {
  throw new Error(`${abcPath}: ${perNote.length} lyric syllables for ${sounding} sounding notes`);
}

// the syllables the front end reads, embedded so a duet page and the CLI agree to the note
const out2 = execFileSync("cmd.exe", ["/c", "poc\\bin\\chimera.bat", "syllables", lyricsText, lang], { encoding: "utf8", maxBuffer: 1 << 24 });
const syls = JSON.parse(out2.slice(out2.indexOf("["))) as { text: string }[];
if (syls.length !== sounding) {
  throw new Error(`${abcPath}: the ${lang} front end read ${syls.length} syllables for ${sounding} notes: ${syls.map((s) => s.text).join(" ")}`);
}

const bpm = Number(bpmArg ?? (fields.Q?.[0] ? /=\s*(\d+)/.exec(fields.Q[0])?.[1] : undefined) ?? 100);
const melody = {
  title: fields.T?.[0] ?? abcPath,
  bpm,
  lang,
  lyrics: lyricsText,
  notes: sung.map((n) => [n.midi, n.beats]),
  syllables: syls,
};
writeFileSync(out, JSON.stringify(melody, null, 2));
console.log(`${out}: ${sounding} notes, ${bpm} bpm — ${syls.map((s) => s.text).join(" ")}`);
if (lyrics) console.log(`  lyrics: ${lyrics}`);
