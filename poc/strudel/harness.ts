/**
 * Strudel, offline: evaluates a pattern and renders it to a WAV the page hands back as base64.
 *
 * `window.__render(code, { cps, cycles, sampleRate })` → `{ wav: base64 }`, so a script can drive
 * the real Strudel sound (samples, synths, filters) without a live audio graph.
 *
 * One render per page. `renderPatternAudio` closes the page's live context and swaps in an
 * `OfflineAudioContext`; Strudel 1.3's effect sends (delay, reverb) are built for the context
 * before the swap and cannot connect across it (`InvalidAccessError`), so a pattern's `.delay()` /
 * `.room()` are dropped here — `strudel.ts` adds echo and space in ffmpeg after the render.
 */
import * as core from "@strudel/core";
import * as mini from "@strudel/mini";
import * as webaudio from "@strudel/webaudio";
import { transpiler } from "@strudel/transpiler";

declare global {
  interface Window {
    __render: (code: string, o: { cps?: number; cycles?: number; sampleRate?: number }) => Promise<{ wav: string; seconds: number }>;
    __ready: boolean;
  }
}

const status = document.getElementById("status")!;
const say = (s: string) => {
  status.textContent = s;
  console.log(`[harness] ${s}`);
};

async function boot() {
  // the modules the repl puts on the page: note, s, stack, mini notation, samples, …
  await core.evalScope(core, mini, webaudio);
  // the oscillator sounds (sawtooth, square, supersaw …) are registered, not loaded: without them
  // `s("sawtooth")` finds nothing
  webaudio.registerSynthSounds();
  say("modules ready");

  // renderPatternAudio downloads its WAV: keep the blob instead, and stop the click navigating
  let blob: Blob | null = null;
  const create = URL.createObjectURL.bind(URL);
  URL.createObjectURL = (b: Blob) => {
    if (b.type.includes("wav")) blob = b;
    return create(b);
  };
  HTMLAnchorElement.prototype.click = function () {};

  let done = false;
  window.__render = async (code, o) => {
    if (done) throw new Error("this page has already rendered (one render per page: open another)");
    done = true;
    const cps = o.cps ?? 0.5;
    const cycles = o.cycles ?? 8;
    const sampleRate = o.sampleRate ?? 48000;
    // the drum machines, loaded before the render so its samples are decoded and ready
    await webaudio.samples("github:tidalcycles/dirt-samples");
    say("samples ready");
    blob = null;
    const { pattern } = await core.evaluate(code, transpiler);
    if (!pattern || typeof pattern.queryArc !== "function") throw new Error("the code did not evaluate to a pattern");
    say("rendering");
    await webaudio.renderPatternAudio(pattern, cps, 0, cycles, sampleRate, 1024, false, undefined);
    if (!blob) throw new Error("the render produced no WAV");
    const bytes = new Uint8Array(await blob.arrayBuffer());
    // base64 in chunks (a 20 s render is ~4 MB)
    let bin = "";
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return { wav: btoa(bin), seconds: cycles / cps };
  };
  window.__ready = true;
  say("ready");
}

boot().catch((e) => {
  say(`failed: ${e instanceof Error ? e.message : String(e)}`);
  console.error(e);
});
