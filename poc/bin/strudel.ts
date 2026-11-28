/**
 * A Strudel pattern → a WAV, through the real Strudel sound engine (samples, synths, filters,
 * effects), rendered offline with `renderPatternAudio`.
 *
 *   bun poc/bin/strudel.ts poc/songs/tune.strudel [out.wav] [--bpm 104] [--bars 5] [--beats 4]
 *
 * The pattern is the file's text, so anything strudel.cc plays plays here: `s("bd*4")`,
 * `note("<c2 e2>").s("sawtooth")`, `.lpf() .room() .delay()`. One cycle is `--beats` beats.
 */
import { chromium } from "playwright-core";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";

/** a command, its output, and a clear error when it fails */
function run(cmd: string, argv: string[]) {
  const r = Bun.spawnSync([cmd, ...argv], { stdout: "pipe", stderr: "pipe" });
  if (r.exitCode !== 0) throw new Error(`${cmd} ${argv.join(" ")}\n${r.stderr.toString()}`);
  return r.stdout.toString();
}

const args = process.argv.slice(2);
const flag = (name: string, def?: string) => {
  const i = args.indexOf(`--${name}`);
  if (i < 0) return def;
  const v = args[i + 1];
  args.splice(i, 2);
  return v;
};
const bpm = Number(flag("bpm", "104"));
const beats = Number(flag("beats", "4"));
const [patternPath, outArg] = args;
if (!patternPath) {
  console.error("usage: bun poc/bin/strudel.ts <pattern.strudel> [out.wav] [--bpm 104] [--bars 5] [--beats 4]");
  process.exit(1);
}
const out = outArg ?? patternPath.replace(/\.strudel$/i, "-strudel.wav");
const code = readFileSync(patternPath, "utf8");
// how long the song needs, from a melody file beside the pattern (or --bars)
const melodyPath = patternPath.replace(/\.strudel$/i, ".json");
let cycles = Number(flag("bars", "0"));
if (!cycles) {
  try {
    const m = JSON.parse(readFileSync(melodyPath, "utf8")) as { notes: [number, number][] };
    cycles = Math.ceil(m.notes.reduce((s, [, b]) => s + b, 0) / beats);
  } catch {
    cycles = 8;
  }
}
mkdirSync("poc/out", { recursive: true });

/** a dev server that serves the harness (the app's own one may predate the file) */
let child: ReturnType<typeof Bun.spawn> | null = null;
async function server(): Promise<{ base: string; own: boolean }> {
  for (const port of [5317, 5390]) {
    try {
      const r = await fetch(`http://127.0.0.1:${port}/poc/strudel/harness.html`);
      if (r.ok) return { base: `http://127.0.0.1:${port}`, own: false };
    } catch {
      // not running
    }
  }
  const port = 5391;
  child = Bun.spawn(["bun", "x", "vite", "--port", String(port), "--host", "127.0.0.1"], { stdout: "ignore", stderr: "ignore" });
  const base = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 40; i++) {
    try {
      if ((await fetch(`${base}/poc/strudel/harness.html`)).ok) return { base, own: true };
    } catch {
      // still starting
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`no server answered on ${base}`);
}

const { base, own } = await server();
const browser = await chromium.launch({
  channel: "chrome",
  headless: true,
  args: ["--autoplay-policy=no-user-gesture-required", "--mute-audio"],
});
const page = await browser.newPage();
const logs: string[] = [];
page.on("pageerror", (e) => logs.push(e.message));
await page.goto(`${base}/poc/strudel/harness.html`, { waitUntil: "networkidle" });
await page.waitForFunction(() => (window as unknown as { __ready?: boolean }).__ready === true, null, { timeout: 180_000 });

const cps = bpm / 60 / beats;
const t0 = Date.now();
const r = (await page.evaluate(
  ([c, o]) => (window as unknown as { __render: (c: string, o: object) => Promise<{ wav: string }> }).__render(c, o),
  [code, { cps, cycles }],
)) as { wav: string };
await browser.close();
if (own && child) child.kill();
const raw = out.replace(/\.wav$/i, "-dry.wav");
writeFileSync(raw, Buffer.from(r.wav, "base64"));

// Strudel 1.3's offline render drops its delay and reverb sends (they belong to the live context it
// swaps away), so the space goes on here: a convolution reverb from a synthetic impulse, and an echo
if (flag("fx", "on") !== "off") {
  const ir = "poc/out/ir.wav";
  if (!existsSync(ir)) {
    run("ffmpeg", ["-y", "-loglevel", "error", "-f", "lavfi", "-i", "anoisesrc=d=1.6:c=pink:a=0.6", "-af", "afade=t=out:st=0:d=1.6:curve=exp,lowpass=f=3800,volume=2", "-ar", "48000", "-ac", "2", ir]);
  }
  run("ffmpeg", [
    "-y", "-loglevel", "error", "-i", raw, "-i", ir,
    "-filter_complex",
    "[0:a]aecho=0.85:0.7:250|500:0.28|0.14[d];[d][1:a]afir=dry=9:wet=4,alimiter=limit=0.8[out]",
    "-map", "[out]", "-ar", "48000", "-ac", "2", out,
  ]);
}
console.log(`${out}: ${cycles} cycles (${(cycles / cps).toFixed(2)} s), ${bpm} bpm, ${beats} beats per cycle, rendered in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
if (logs.length) console.warn("page errors:", logs.slice(0, 3));
