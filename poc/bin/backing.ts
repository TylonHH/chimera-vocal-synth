/**
 * A backing track for a song, from the same melody file: bass, chords and drums in the style of a
 * small tracker — square, triangle and noise, the sound of an 8-bit console — written to a WAV that
 * `song.ts --music` mixes under the voice.
 *
 *   bun poc/bin/backing.ts poc/songs/tune.json [out.wav] [--chords "C F C G"] [--drums none|basic|busy]
 *
 * The chords are one per bar of four beats and repeat; `C`, `Am`, `G7`, `F#m` all parse. The
 * melody's own `t0` and `bpm` place everything, so the mix shares the voice's sample 0.
 */
import { writeFileSync } from "node:fs";

const FS = 48000;
const args = process.argv.slice(2);
const flag = (name: string, def?: string) => {
  const i = args.indexOf(`--${name}`);
  if (i < 0) return def;
  const v = args[i + 1];
  args.splice(i, 2);
  return v;
};
const chordsArg = flag("chords", "C F C G");
const drums = flag("drums", "basic");
const [songPath, outArg] = args;
if (!songPath) {
  console.error('usage: bun poc/bin/backing.ts song.json [out.wav] [--chords "C F C G"] [--drums basic]');
  process.exit(1);
}
const out = outArg ?? songPath.replace(/\.json$/i, "-backing.wav");

interface Melody {
  bpm: number;
  t0?: number;
  notes: [number, number][];
}
const song: Melody = await Bun.file(songPath).json();
const beat = 60 / song.bpm;
const t0 = song.t0 ?? 0.3;
const beats = song.notes.reduce((s, [, b]) => s + b, 0);
const dur = t0 + beats * beat + 1.0;
const n = Math.ceil(dur * FS);
const mix = new Float32Array(n);

// ---------------------------------------------------------------- the score
const NAMES: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
/** `Am`, `G7`, `F#`, `Bb`, `C/E` → the chord's pitch classes, root first */
function chord(name: string): { root: number; tones: number[]; minor: boolean } {
  const core = name.split("/")[0];
  const m = /^([A-G][#b]?)(.*)$/.exec(core);
  if (!m) throw new Error(`no chord ${name}`);
  const pc = NAMES[m[1][0]] + (m[1][1] === "#" ? 1 : m[1][1] === "b" ? -1 : 0);
  const rest = m[2];
  const minor = /^m(?!aj)/.test(rest);
  const seventh = /7/.test(rest);
  const tones = [0, minor ? 3 : 4, 7, ...(seventh ? [10] : [])];
  return { root: ((pc % 12) + 12) % 12, tones, minor };
}
const prog = chordsArg.split(/\s+/).filter(Boolean).map(chord);
const bar = 4;

// ---------------------------------------------------------------- the instruments
/** a square wave one octave's pitch class up from MIDI `m`, `len` seconds, at `gain` */
function tone(t: number, m: number, len: number, gain: number, shape: "square" | "triangle" | "saw", decay = 0.35) {
  const f = 440 * 2 ** ((m - 69) / 12);
  const i0 = Math.round(t * FS);
  const i1 = Math.min(n, Math.round((t + len) * FS));
  for (let i = Math.max(0, i0); i < i1; i++) {
    const x = (i - i0) / FS;
    const phase = (f * x) % 1;
    const env = Math.exp(-x / (len * decay)) * Math.min(1, x / 0.004);
    const v = shape === "square" ? (phase < 0.5 ? 1 : -1) : shape === "triangle" ? 4 * Math.abs(phase - 0.5) - 1 : 2 * phase - 1;
    mix[i] += v * env * gain;
  }
}
let seed = 0x2f6e2b1;
const noise = () => {
  seed ^= seed << 13;
  seed ^= seed >>> 17;
  seed ^= seed << 5;
  return ((seed >>> 0) / 0xffffffff) * 2 - 1;
};
function drum(t: number, kind: "kick" | "snare" | "hat", gain: number) {
  const i0 = Math.round(t * FS);
  const len = kind === "kick" ? 0.16 : kind === "snare" ? 0.13 : 0.045;
  const i1 = Math.min(n, i0 + Math.round(len * FS));
  let lp = 0;
  for (let i = Math.max(0, i0); i < i1; i++) {
    const x = (i - i0) / FS;
    let v: number;
    if (kind === "kick") {
      const f = 120 * Math.exp(-x / 0.03) + 45;
      v = Math.sin(2 * Math.PI * f * x) * Math.exp(-x / 0.05);
    } else {
      lp = lp * 0.35 + noise() * 0.65;
      v = lp * Math.exp(-x / (kind === "snare" ? 0.06 : 0.02));
    }
    mix[i] += v * Math.min(1, x / 0.002) * gain;
  }
}

// ---------------------------------------------------------------- the parts
for (let b = 0; b < beats; b++) {
  const t = t0 + b * beat;
  const c = prog[Math.floor(b / bar) % prog.length];
  const rootMidi = 36 + c.root; // C2..B2
  // bass: the root on the beat, the fifth on the off-beat of 1 and 3
  tone(t, rootMidi, beat * 0.9, 0.18, "triangle", 0.5);
  if (b % 4 === 2) tone(t, rootMidi + 7, beat * 0.8, 0.12, "triangle", 0.5);
  // chords: a short strum at the top of each bar, and again on beat 3
  if (b % 4 === 0 || b % 4 === 2) {
    for (const tone0 of c.tones) tone(t, 60 + c.root + tone0, beat * 1.6, 0.045, "square", 0.9);
  }
  // arpeggio: the chord's tones walking up, an eighth behind the beat
  const arp = c.tones[b % c.tones.length] ?? 0;
  tone(t + beat * 0.5, 72 + c.root + arp, beat * 0.45, 0.035, "square", 0.7);

  if (drums !== "none") {
    if (b % 4 === 0 || b % 4 === 2) drum(t, "kick", 0.35);
    if (b % 4 === 1 || b % 4 === 3) drum(t, "snare", 0.2);
    if (drums === "busy" ? b % 2 === 1 : b % 4 === 3) drum(t + beat * 0.5, "hat", 0.12);
    if (drums === "busy") drum(t, "hat", 0.05);
  }
}

// ---------------------------------------------------------------- the file
let peak = 0;
for (const v of mix) peak = Math.max(peak, Math.abs(v));
const g = peak > 0 ? 0.5 / peak : 1;
const pcm = new Int16Array(n);
for (let i = 0; i < n; i++) pcm[i] = Math.max(-32767, Math.min(32767, Math.round(mix[i] * g * 32767)));
const header = new DataView(new ArrayBuffer(44));
const str = (o: number, s: string) => [...s].forEach((ch, i) => header.setUint8(o + i, ch.charCodeAt(0)));
str(0, "RIFF");
header.setUint32(4, 36 + pcm.byteLength, true);
str(8, "WAVE");
str(12, "fmt ");
header.setUint32(16, 16, true);
header.setUint16(20, 1, true);
header.setUint16(22, 1, true);
header.setUint32(24, FS, true);
header.setUint32(28, FS * 2, true);
header.setUint16(32, 2, true);
header.setUint16(34, 16, true);
str(36, "data");
header.setUint32(40, pcm.byteLength, true);
const bytes = new Uint8Array(44 + pcm.byteLength);
bytes.set(new Uint8Array(header.buffer), 0);
bytes.set(new Uint8Array(pcm.buffer), 44);
writeFileSync(out, bytes);
console.log(`${out}: ${dur.toFixed(2)} s, ${beats} beats, ${song.bpm} bpm, chords ${chordsArg}, drums ${drums}`);
