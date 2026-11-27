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
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";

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
  Bun.spawn(["bun", "x", "vite", "--port", String(port), "--host", "127.0.0.1"], { stdout: "ignore", stderr: "ignore" });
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
if (own) Bun.spawnSync(["taskkill", "/PID", String(0)]); // the vite child dies with this process
writeFileSync(out, Buffer.from(r.wav, "base64"));
console.log(`${out}: ${cycles} cycles (${(cycles / cps).toFixed(2)} s), ${bpm} bpm, ${beats} beats per cycle, rendered in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
if (logs.length) console.warn("page errors:", logs.slice(0, 3));
