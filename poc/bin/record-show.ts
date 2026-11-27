/**
 * Records a duet show to a 9:16 video: opens `?show=<id>`, plays it, captures the page's frames
 * with their own timestamps (Chrome's screencast), and muxes the show's mix as the soundtrack.
 *
 *   bun poc/bin/record-show.ts <show-id> [out.mp4] [url]
 *
 * The picture is the app's duet page replaying the render's telemetry, so the video shows exactly
 * what the engine did when it sang. Frames keep their capture times, so the video is not slowed
 * down when a frame takes longer than 1/30 s.
 */
import { chromium } from "playwright-core";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const id = process.argv[2];
if (!id) {
  console.error("usage: bun poc/bin/record-show.ts <show-id> [out.mp4] [url]");
  process.exit(1);
}
const out = process.argv[3] ?? `poc/out/${id}-9x16.mp4`;
let base = process.argv[4] ?? "http://127.0.0.1:5317";
const urlOf = (b: string) => `${b}/?show=${id}`;
const W = 1080;
const H = 1920;

/** whether a server has this show (Vite reads public/ when it starts, so a fresh one needs a restart) */
async function servesShow(b: string): Promise<boolean> {
  try {
    const r = await fetch(`${b}/shows/${id}/show.json`);
    return (r.headers.get("content-type") ?? "").includes("json");
  } catch {
    return false;
  }
}

// a show made while the dev server runs isn't in its public/ listing yet: start a server of our own
// for the capture (same app, same files), so one command works end to end
let own: ReturnType<typeof Bun.spawn> | null = null;
if (!(await servesShow(base))) {
  const port = 5390;
  base = `http://127.0.0.1:${port}`;
  own = Bun.spawn(["bun", "x", "vite", "--port", String(port), "--host", "127.0.0.1"], { stdout: "ignore", stderr: "ignore" });
  for (let i = 0; i < 60 && !(await servesShow(base)); i++) await new Promise((r) => setTimeout(r, 500));
  if (!(await servesShow(base))) {
    own.kill();
    throw new Error(`no server served ${id}/show.json (tried ${base}); is the app built?`);
  }
  console.log(`started a dev server on ${base} for the capture`);
}
const url = urlOf(base);
const framesDir = "poc/out/frames";
rmSync(framesDir, { recursive: true, force: true });
mkdirSync(framesDir, { recursive: true });

// Vite reads public/ when it starts: a show made while it runs needs a restart of the dev server
const res = await fetch(`${base}/shows/${id}/show.json`);
if (!res.headers.get("content-type")?.includes("json")) {
  throw new Error(`${base}/shows/${id}/show.json: the dev server answered with the page, not the show — restart \`bun x vite\` after making a show`);
}
const show = (await res.json()) as { audio: string };
const mixPath = join("public", "shows", id, show.audio);

const browser = await chromium.launch({
  channel: "chrome",
  headless: true,
  args: ["--autoplay-policy=no-user-gesture-required", "--mute-audio", "--hide-scrollbars"],
});
const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
const errors: string[] = [];
page.on("pageerror", (e) => errors.push(e.message));
await page.goto(url, { waitUntil: "networkidle" });
await page.waitForSelector("canvas", { timeout: 60_000 });
await page.waitForTimeout(1500);

const duration = await page.evaluate(async (src) => {
  const ctx = new OfflineAudioContext(1, 1, 48000);
  return (await ctx.decodeAudioData(await (await fetch(src)).arrayBuffer())).duration;
}, `${base}/shows/${id}/${show.audio}`);
console.log(`duration ${duration.toFixed(2)} s`);

// Chrome's own screencast: every painted frame with the time it was captured
const cdp = await page.context().newCDPSession(page);
const frames: { file: string; t: number }[] = [];
let recording = true;
cdp.on("Page.screencastFrame", (f: { data: string; sessionId: number; metadata: { timestamp: number } }) => {
  void cdp.send("Page.screencastFrameAck", { sessionId: f.sessionId }).catch(() => {});
  if (!recording) return;
  const file = join(framesDir, `${String(frames.length).padStart(5, "0")}.png`);
  writeFileSync(file, Buffer.from(f.data, "base64"));
  frames.push({ file, t: f.metadata.timestamp });
});
await cdp.send("Page.startScreencast", { format: "png", everyNthFrame: 1, maxWidth: W, maxHeight: H });

// the click's moment, on the frames' own clock (both are epoch seconds): the show's sample 0
await page.getByRole("button", { name: /^Play$/ }).click();
const clicked = await page.evaluate(() => Date.now() / 1000);
await page.waitForTimeout(duration * 1000 + 1200);
recording = false;
await cdp.send("Page.stopScreencast");
await browser.close();
own?.kill();
const kept = frames.filter((f) => f.t >= clicked);
const t0 = kept[0]?.t ?? clicked;
for (const f of kept) f.t -= t0;
console.log(`frames ${kept.length} over ${(kept.at(-1)?.t ?? 0).toFixed(2)} s (${frames.length - kept.length} dropped before the click)`);

// variable frame rate: each frame lasts until the next one was captured
const list = kept.map((f, i) => {
  const next = kept[i + 1]?.t ?? f.t + 1 / 30;
  return `file '${resolve(f.file).replace(/\\/g, "/")}'\nduration ${(next - f.t).toFixed(4)}`;
});
writeFileSync(join(framesDir, "list.txt"), list.join("\n") + `\nfile '${resolve(kept.at(-1)!.file).replace(/\\/g, "/")}'\n`);

const { execFileSync } = await import("node:child_process");
execFileSync("ffmpeg", [
  "-y", "-loglevel", "error",
  "-f", "concat", "-safe", "0", "-i", join(framesDir, "list.txt"),
  "-i", mixPath,
  "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "18", "-r", "30",
  "-c:a", "aac", "-b:a", "192k",
  "-shortest",
  out,
], { stdio: "inherit" });
if (errors.length) console.warn("page errors:", errors.slice(0, 5));
console.log(out);
