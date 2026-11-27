/**
 * Sings German words in the app and saves the app's own 9:16 clip.
 *
 *   bun poc/bin/record-sing.ts "Guten Abend, gut Nacht" [out.mp4]
 *
 * It drives the real page: sets the lyrics, picks German, presses Record video, and saves the clip
 * the page offers when the song ends (720×1280, MP4 where the browser records it). The headless
 * recorder drops a clip now and then (its MediaRecorder reports an error); each attempt gets a
 * fresh page, since a recorder that failed once stays failed.
 */
import { chromium } from "playwright-core";
import { mkdirSync } from "node:fs";

const lyrics = process.argv[2];
if (!lyrics) {
  console.error('usage: bun poc/bin/record-sing.ts "Guten Abend, gut Nacht" [out.mp4]');
  process.exit(1);
}
const out = process.argv[3] ?? "poc/out/sing-9x16.mp4";
mkdirSync("poc/out", { recursive: true });

const browser = await chromium.launch({
  // the installed Chrome, not the bundled headless shell: its recorder (MediaRecorder, H.264)
  // works there and drops clips in the shell
  channel: "chrome",
  headless: true,
  args: ["--autoplay-policy=no-user-gesture-required", "--mute-audio"],
});

/** one attempt: a fresh page, the words, Record video, the clip */
async function attempt(n: number): Promise<boolean> {
  const page = await browser.newPage({ viewport: { width: 1080, height: 1920 }, deviceScaleFactor: 1, acceptDownloads: true });
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  await page.goto("http://127.0.0.1:5317/", { waitUntil: "networkidle" });
  await page.waitForSelector(".screen.left canvas", { timeout: 60_000 });
  await page.waitForTimeout(1200);

  // German, then the words (the textarea is React's: set it the way typing does)
  await page.locator('[aria-label="German"]').click();
  await page.locator("textarea").first().evaluate((el, text) => {
    const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!;
    set.call(el, text);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  }, lyrics);
  await page.waitForTimeout(500);

  const download = page.waitForEvent("download", { timeout: 240_000 });
  await page.getByTitle("Sing it again and record the face into a video").click();
  // the recorder stops when the song ends: poll the page (a fresh page each attempt, after a
  // recorder failure, is the only way back)
  let has = false;
  for (let i = 0; i < 120; i++) {
    await page.waitForTimeout(2000);
    const st = await page.evaluate(() => ({
      recording: !!document.querySelector('[title="Sing it again and record the face into a video"]')?.textContent?.includes("Cancel"),
      clips: [...document.querySelectorAll("a[download]")].filter((a) => (a.getAttribute("download") ?? "").startsWith("chimera-")).length,
    }));
    if (!st.recording) {
      has = st.clips > 0;
      break;
    }
  }
  if (!has) {
    console.warn(`attempt ${n}: the recorder dropped the clip`);
    await page.close();
    return false;
  }
  await page.locator('a[download^="chimera-"]').first().click({ force: true });
  await (await download).saveAs(out);
  console.log(`saved ${out}`);
  if (errors.length) console.warn("page errors:", errors.slice(0, 5));
  await page.close();
  return true;
}

for (let n = 1; n <= 5; n++) {
  if (await attempt(n)) {
    await browser.close();
    process.exit(0);
  }
}
await browser.close();
throw new Error("the recorder dropped five clips");

